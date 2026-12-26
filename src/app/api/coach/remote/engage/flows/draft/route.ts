import { NextRequest, NextResponse } from "next/server";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { flowDraftCoach } from "@/lib/claude";
import { FLOW_DESCRIPTION_MAX, FLOW_DESCRIPTION_MIN, FLOW_DRAFT_SYSTEM, flowDraftPrompt, parseFlowDraft } from "@/lib/coach/remote/engage/flowDraft";
import { readJsonObject } from "@/lib/api/readJsonObject";
import { withAiRunClaim } from "@/lib/api/aiRunClaim";
import { flowDraftRunKey } from "@/lib/coach/remote/askRunKey";

/**
 * POST /api/coach/remote/engage/flows/draft { description } → { draft: { name, steps, dropped } } (gap C-AI-30).
 * Anyone who makes flows (a rep their own, a manager the company's) may ask; nothing is stored — the draft fills the
 * flow editor and is saved only through POST /engage/flows, with its checks and its own rule on company flows (§3.3).
 * The model sees only the description: no deal, call or customer data. The AI-off verdict comes from the call
 * (r.suppressed, §2.2) → 409, said; an unusable answer → 422, said; never an empty flow. The same description pressed
 * again while the first is drafted is a 409 busy answer, not a second paid draft (askRunKey.flowDraftRunKey, sweep 2026-12-26).
 */
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  const limited = rateLimit(req, { id: "remote-flow-draft", windowMs: 60_000, max: 10 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  let b: { description?: unknown };
  try {
    b = await readJsonObject(req);
  } catch {
    return NextResponse.json({ error: "Expected a JSON body." }, { status: 400 });
  }
  const description = typeof b.description === "string" ? b.description.trim() : "";
  if (description.length < FLOW_DESCRIPTION_MIN || description.length > FLOW_DESCRIPTION_MAX) return NextResponse.json({ error: `Say what the flow should do in ${FLOW_DESCRIPTION_MIN} to ${FLOW_DESCRIPTION_MAX.toLocaleString("en-US")} characters.` }, { status: 400 });
  return withAiRunClaim({ key: flowDraftRunKey(ctx.userId, description), companyId: ctx.companyId, maxDurationSeconds: maxDuration, label: "flow-draft" }, async () => {
    const r = await flowDraftCoach({ companyId: ctx.companyId, systemPrompt: FLOW_DRAFT_SYSTEM, userMessage: flowDraftPrompt(description) });
    if (r.suppressed) return NextResponse.json({ error: "AI writing help is off for your account right now, so it can't draft a flow. Build it step by step." }, { status: 409 });
    const draft = parseFlowDraft(r.text);
    if (!draft) {
      console.error(`[flow-draft] unusable draft company=${ctx.companyId} model=${r.model}`);
      return NextResponse.json({ error: "Couldn't make a flow from that. Say it another way, or build it step by step." }, { status: 422 });
    }
    return NextResponse.json({ draft });
  });
}
