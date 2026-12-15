import { NextRequest, NextResponse } from "next/server";
import { rateLimit } from "@/lib/api/rateLimit";
import { readBody } from "@/lib/api/validate";
import { requireExtensionAuth } from "@/lib/api/extensionAuth";
import { eloguardAllowed, NO_BUILD_TEXT } from "@/lib/eloguard/access";
import { llmCall } from "@/lib/llm";
import { ASSESS_SYSTEM, AssessBody, assessMessage, parseAssessment } from "@/lib/eloguard/assess";

/**
 * POST /api/eloguard/assess — Eloguard's AI second opinion on one borderline inbox message (docs 10, 2026-12-15).
 *
 * The guardExtensionRequest order, with Eloguard's entitlement in place of the C.A.R.E plan:
 *   1. per-IP flood guard before auth  2. Bearer token (removed users, no company and the forced password change are
 *   refused there)  3. eloguardAllowed(companyId)  4. 30 a minute per user  5. strict body.
 * Every refusal happens BEFORE the AI call. The provider is the one elostate.com already uses (llmCall /
 * chooseProvider), and llmCall meters the call through recordAiUsage under engine "eloguard_assess".
 *
 * NEVER STORED: the message text goes to the provider for this one call and nowhere else: no table, no event, no log
 * line. Errors are logged without it. Not part of the §3.4 control window: this is a security check, not guidance.
 *
 * Replies: 200 { verdict, reason } · 400 / 401 / 403 / 429 / 502 / 503 { error }. The extension treats every error as
 * "no second opinion" and keeps its local result.
 */
export const runtime = "nodejs";
export const maxDuration = 30;

export async function POST(req: NextRequest) {
  const preAuth = rateLimit(req, { id: "eloguard-ext", windowMs: 60_000, max: 60 });
  if (preAuth) return preAuth;

  const auth = await requireExtensionAuth(req);
  if (!auth.ok) return auth.response;
  if (!eloguardAllowed(auth.companyId)) return NextResponse.json({ error: NO_BUILD_TEXT }, { status: 403 });

  const limited = rateLimit(req, { id: `eloguard-assess:${auth.userId}`, windowMs: 60_000, max: 30, perCaller: true });
  if (limited) return limited;

  const body = await readBody(req, AssessBody);
  if (body instanceof NextResponse) return body;

  let text: string;
  try {
    const r = await llmCall({
      systemPrompt: ASSESS_SYSTEM,
      messages: [{ role: "user", content: assessMessage(body) }],
      maxTokens: 300,
      expectJson: true,
      attribution: { engine: "eloguard_assess", companyId: auth.companyId },
    });
    text = r.text;
  } catch (e) {
    // The error's kind only: a provider error can echo the request, and the request carries the message.
    const kind = (e as { kind?: unknown } | null)?.kind;
    console.error(`[eloguard-assess] AI call failed: ${typeof kind === "string" ? kind : "error"}`);
    return NextResponse.json({ error: "The second opinion isn't available right now." }, { status: 503 });
  }

  const verdict = parseAssessment(text);
  if (!verdict) {
    console.error("[eloguard-assess] the model's answer was not a valid verdict");
    return NextResponse.json({ error: "The second opinion came back unreadable." }, { status: 502 });
  }
  return NextResponse.json(verdict);
}
