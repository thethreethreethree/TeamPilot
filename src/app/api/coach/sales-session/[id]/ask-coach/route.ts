import { isSalesCall, NOT_A_SALES_CALL } from "@/lib/coach/v5/salesOnly";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { getCurrentCompanyId } from "@/lib/supabase/auth-helpers";
import { readBody } from "@/lib/api/validate";
import { rateLimit } from "@/lib/api/rateLimit";
import { getSession } from "@/lib/data/salesCoach";
import { askCoach } from "@/lib/coach/remote/askCoach";
import { askRunKey } from "@/lib/coach/remote/askRunKey";
import { withAiRunClaim } from "@/lib/api/aiRunClaim";

/**
 * POST /api/coach/sales-session/[id]/ask-coach
 *
 * Ask Coach on a session. The C.A.R.E ask-coach grades a DRAFT reply
 * before sending; a post-call session has no draft, so here it means:
 * the agent asks a free-form question about the conversation and gets
 * coaching grounded in the transcript + sales methodology. (Interpretation
 * surfaced in the build report — confirm it matches intent.)
 *
 * Obeys the tone law (§3.3/§3.4): kind, growth-oriented, specific to the
 * transcript, never a verdict.
 *
 * RSS Phase 6 (2026-11-20): multi-turn and saved (`chatId`), answering with [n] citations that resolve to a line
 * and its time — the engine is askCoach (one module for this route and the cross-call ask).
 *
 * The run holds a claim while it answers (sweep 2026-12-25; askRunKey, aiRunClaim): a second tab asking the same question
 * in the same chat while the first is answering is a 409 with `building: true` and pays nothing; the screen reads the
 * saved chats instead. The key is the cross-call Ask's own for one call (A21), so a press there and here at once is one run.
 */

const Body = z.object({
  question: z.string().min(3).max(2000),
  /** Continue a saved chat (RSS Phase 6). Omit to start one. */
  chatId: z.string().uuid().optional(),
});

// The coach's instructions (and the citation rule) live in src/lib/coach/remote/askCoach.ts ASK_SYSTEM.

// LLM route: allow a longer LLM/stream budget than Vercel's short default (class-swept
// 2026-07-09 — 50e4ba1 declared maxDuration on finalize/summarize only; this closes the class).
export const maxDuration = 60;

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const limited = rateLimit(req, {
    id: "sales-session-ask-coach",
    windowMs: 60_000,
    max: 30,
  });
  if (limited) return limited;

  const { id } = await context.params;
  const body = await readBody(req, Body);
  if (body instanceof NextResponse) return body;

  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth?.user) {
    return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  }
  const companyId = (await getCurrentCompanyId()) ?? undefined;
  // No company (signed out of a team, or removed): refuse before any paid AI call. Leaving companyId
  // out would skip the §3.4 control gate and bill nobody (review 2026-12-14).
  if (!companyId) return NextResponse.json({ error: "Your account is not on a team." }, { status: 403 });

  const session = await getSession(id);
  if (!session) {
    return NextResponse.json(
      { error: "Session not found or not accessible." },
      { status: 404 }
    );
  }
  // Sales calls only (2026-10-09, salesOnly.ts): meetings and huddles have their own review; no sales engine runs.
  if (!isSalesCall(session.sessionKind)) return NextResponse.json(NOT_A_SALES_CALL, { status: 409 });
  // RSS Phase 6 (0281): multi-turn, saved, with [n] line citations — src/lib/coach/remote/askCoach.ts. The transcript
  // is read and fenced (CONVERSATION_IS_DATA) inside askCoach, through this caller's own client.
  const userId = auth.user.id;
  const key = askRunKey(userId, { question: body.question, sessionIds: [id], chatId: body.chatId ?? null, deep: false });
  // holderMaxSeconds: the cross-call Ask (maxDuration 120) holds the same key, so a claim it holds is not cleared early.
  return withAiRunClaim({ key, companyId, maxDurationSeconds: maxDuration, holderMaxSeconds: 120, label: "sales-session-ask-coach" }, async () => {
    const r = await askCoach({
      db: supabase,
      companyId,
      userId,
      sessionIds: [id],
      question: body.question,
      chatId: body.chatId ?? null,
    });
    if (!r.ok) {
      if (r.status === 502) console.error("[coach/sales-session/ask-coach] empty answer from model (not suppressed)");
      return NextResponse.json({ error: r.error }, { status: r.status });
    }
    if (r.suppressed) return NextResponse.json({ answer: null, suppressed: true });
    // saved: false when the best-effort save failed (review round 61): the panel marks the answer as kept nowhere.
    return NextResponse.json({ answer: r.answer, chatId: r.chatId, citations: r.citations, saved: r.saved !== false });
  });
}
