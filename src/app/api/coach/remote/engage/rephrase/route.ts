import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { readBody } from "@/lib/api/validate";
import { emailRephraseCoach } from "@/lib/claude";
import { withAiRunClaim } from "@/lib/api/aiRunClaim";
import { rephraseRunKey } from "@/lib/coach/remote/askRunKey";
import { parseRephrase, rephrasePrompt, REPHRASE_MAX, REPHRASE_MIN, REPHRASE_SYSTEM, TONES } from "@/lib/coach/remote/engage/rephrase";

/**
 * POST /api/coach/remote/engage/rephrase { text, tone } → { text } (gap C-ENG-42). Any signed-in person: it reads nothing
 * but the text they send, and writes nothing — the rewrite replaces the email on their screen, with an undo. The AI's
 * own verdict decides "off" (a company in its month-1 control, §3.4): 409, said. An answer that adds a number the rep
 * didn't write, or comes back empty or unchanged, is a 502 — never sent back as if it were their email. The same text in
 * the same tone pressed again while the first rewrite runs is a 409 busy answer, not a second paid rewrite
 * (askRunKey.rephraseRunKey, sweep 2026-12-26).
 */
export const maxDuration = 60;
const Body = z.object({ text: z.string().trim().min(REPHRASE_MIN).max(REPHRASE_MAX), tone: z.enum(TONES) });

export async function POST(req: NextRequest) {
  const limited = rateLimit(req, { id: "engage-rephrase", windowMs: 60_000, max: 20 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const body = await readBody(req, Body);
  if (body instanceof NextResponse) return body;
  return withAiRunClaim({ key: rephraseRunKey(ctx.userId, body), companyId: ctx.companyId, maxDurationSeconds: maxDuration, label: "engage-rephrase" }, async () => {
    const r = await emailRephraseCoach({ companyId: ctx.companyId, systemPrompt: REPHRASE_SYSTEM, userMessage: rephrasePrompt(body.text, body.tone) });
    if (r.suppressed) return NextResponse.json({ error: "AI writing help is off for your account right now." }, { status: 409 });
    const text = parseRephrase(r.text, body.text);
    if (!text) return NextResponse.json({ error: "The rewrite didn't come back usable — your email is unchanged. Try again." }, { status: 502 });
    return NextResponse.json({ text });
  });
}
