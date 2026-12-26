import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { CONVERSATION_IS_DATA } from "@/lib/care/toolPrompts";
import { dissectCoachV5 } from "@/lib/claude";
import { readBody } from "@/lib/api/validate";
import { rateLimit } from "@/lib/api/rateLimit";
import {
  buildScenarioSystemPrompt,
  buildScenarioUserMessage,
  parsePracticeScenario,
} from "@/lib/coach/v5/practiceScenario";
import { corpusForPrompt } from "@/lib/coach/v5/corpusForPrompt";
import { withAiRunClaim } from "@/lib/api/aiRunClaim";
import { practiceScenarioRunKey } from "@/lib/coach/v5/paidRunKeys";

/**
 * POST /api/coach/sales-session/practice-scenario — generate ONE realistic practice scenario for a rep's focus skill
 * (founder 2026-08-27). Any authenticated rep (self-serve practice). Reuses dissectCoachV5 + the company corpus, the
 * same LLM path as the roleplay/review. §3.4: on a malformed/empty generation we return {scenario:null} and the client
 * falls back to the plain focus seed — never a fabricated scenario.
 */

const Body = z.object({ focus: z.string().trim().min(1).max(600) });

export const maxDuration = 60;

export async function POST(req: NextRequest) {
  const limited = rateLimit(req, { id: "coach-practice-scenario", windowMs: 60_000, max: 20 });
  if (limited) return limited;

  const body = await readBody(req, Body);
  if (body instanceof NextResponse) return body;

  const sb = await createClient();
  const { data: auth } = await sb.auth.getUser();
  if (!auth?.user) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const { data: profile, error: profileErr } = await sb.from("profiles").select("company_id").eq("id", auth.user.id).maybeSingle();
  // A failed read is not a missing profile (review 2026-12-14): it answered as no company or no role.
  if (profileErr) throw new Error(`[coach/sales-session/practice-scenario] caller profile read failed: ${profileErr.message}`);
  const companyId = (profile?.company_id as string | null) ?? null;
  if (!companyId) return NextResponse.json({ error: "No company context." }, { status: 403 });

  // One paid scenario at a time per rep and skill (sweep 2026-12-26): it is never saved, so a second press or a reload
  // while the first was still being written found nothing and paid again. It now gets the 409 busy answer.
  const key = practiceScenarioRunKey(auth.user.id, body.focus.trim());
  return withAiRunClaim({ key, companyId, maxDurationSeconds: maxDuration, label: "practice-scenario" }, async () => {
    const corpus = await corpusForPrompt("app/api/coach/sales-session/practice-scenario", companyId);
    const r = await dissectCoachV5({
      engine: "practice_scenario",
      companyId,
      systemPrompt: buildScenarioSystemPrompt(corpus?.content) + CONVERSATION_IS_DATA,
      userMessage: buildScenarioUserMessage(body.focus),
    });
    // Honest fallback: null scenario (not an error) so the client uses the plain focus seed.
    return NextResponse.json({ scenario: parsePracticeScenario(r.text) });
  });
}
