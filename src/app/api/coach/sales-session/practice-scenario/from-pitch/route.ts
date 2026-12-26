import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { CONVERSATION_IS_DATA } from "@/lib/care/toolPrompts";
import { dissectCoachV5 } from "@/lib/claude";
import { readBody } from "@/lib/api/validate";
import { rateLimit } from "@/lib/api/rateLimit";
import {
  buildPitchReplaySystemPrompt,
  buildPitchReplayUserMessage,
  parsePracticeScenario,
} from "@/lib/coach/v5/practiceScenario";
import { corpusForPrompt } from "@/lib/coach/v5/corpusForPrompt";
import { withAiRunClaim } from "@/lib/api/aiRunClaim";
import { fromPitchRunKey } from "@/lib/coach/v5/paidRunKeys";

/**
 * POST /api/coach/sales-session/practice-scenario/from-pitch — reconstruct a roleplay from a REAL recorded pitch
 * (founder 2026-08-28: "Role Play" on the Pitch Performance page replays that exact pitch for repetition).
 *
 * Reads the rep's own recorded pitch (RLS-scoped: a non-null `pitches` row proves owner-or-manager access, same
 * gate as the report-card detail), reconstructs the CUSTOMER (persona + the objections they actually raised) from
 * the transcript via the same LLM path as the roleplay/review, and returns the rep's top growth area as `focus`
 * so the roleplay's end review is SCORED on the weak spot from this exact pitch.
 *
 * §3.4: on a missing transcript or a malformed generation we return {scenario:null} (an honest fallback, not an
 * error) so the client uses the plain seed; a not-accessible pitch is a 404, never a leak of another rep's call.
 */

const Body = z.object({ pitchId: z.string().uuid() });

export const maxDuration = 60;

export async function POST(req: NextRequest) {
  const limited = rateLimit(req, { id: "coach-practice-from-pitch", windowMs: 60_000, max: 20 });
  if (limited) return limited;

  const body = await readBody(req, Body);
  if (body instanceof NextResponse) return body;

  const sb = callerScopedDb(req) ?? (await createClient());
  const { data: auth } = await sb.auth.getUser();
  if (!auth?.user) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const { data: profile, error: profileErr } = await sb.from("profiles").select("company_id").eq("id", auth.user.id).maybeSingle();
  // A failed read is not a missing profile (review 2026-12-14): it answered as no company or no role.
  if (profileErr) throw new Error(`[coach/sales-session/practice-scenario/from-pitch] caller profile read failed: ${profileErr.message}`);
  const companyId = (profile?.company_id as string | null) ?? null;
  if (!companyId) return NextResponse.json({ error: "No company context." }, { status: 403 });

  // RLS gates the pitch read to owner-or-manager; a non-null row proves access (mirrors the report-card detail —
  // no separate ownership check needed). A pitch the caller can't see returns 404, never another rep's transcript.
  const { data: pitch, error: pitchErr } = await sb
    .from("pitches")
    .select("id, door_knocks!inner(outcome)")
    .eq("id", body.pitchId)
    .maybeSingle();
  // A failed read is not a missing row (review 2026-12-14): it answered Not found.
  if (pitchErr) throw new Error(`[coach/sales-session/practice-scenario/from-pitch] read failed: ${pitchErr.message}`);
  if (!pitch) return NextResponse.json({ error: "Pitch not found or not accessible." }, { status: 404 });

  const [{ data: tr, error: trErr }, { data: an, error: anErr }] = await Promise.all([
    sb.from("pitch_transcripts").select("text").eq("pitch_id", body.pitchId).maybeSingle(),
    sb.from("pitch_analyses").select("improvements").eq("pitch_id", body.pitchId).maybeSingle(),
  ]);

  // A failed read is not no transcript (review 2026-12-14): it answered scenario null, the honest no-transcript answer.
  if (trErr || anErr) throw new Error(`[practice-scenario/from-pitch] read failed: ${(trErr ?? anErr)?.message}`);
  const transcript = ((tr?.text as string | undefined) ?? "").trim();
  // No transcript → nothing to reconstruct. Honest null (not an error): the client falls back to a plain roleplay.
  if (!transcript) return NextResponse.json({ scenario: null, focus: null });

  const knock = pitch.door_knocks as unknown as { outcome: string } | { outcome: string }[];
  const outcome = (Array.isArray(knock) ? knock[0]?.outcome : knock?.outcome) ?? null;
  // The weak spot from THIS pitch = the top growth opportunity — becomes the roleplay's scored focus.
  const improvements = (an?.improvements as string[] | undefined) ?? [];
  const focus = improvements.find((s) => typeof s === "string" && s.trim())?.trim().slice(0, 600) ?? null;

  // One paid rebuild at a time per asker and pitch (sweep 2026-12-26): the scenario is never saved and the page asks for
  // it on load, so a reload or a second tab while the first was still being built paid again. It now gets the 409 busy
  // answer.
  const key = fromPitchRunKey(auth.user.id, body.pitchId);
  return withAiRunClaim({ key, companyId, maxDurationSeconds: maxDuration, label: "practice-from-pitch" }, async () => {
    const corpus = await corpusForPrompt("app/api/coach/sales-session/practice-scenario/from-pitch", companyId);
    const r = await dissectCoachV5({
      engine: "practice_scenario_from_pitch",
      companyId,
      systemPrompt: buildPitchReplaySystemPrompt(corpus?.content) + CONVERSATION_IS_DATA,
      userMessage: buildPitchReplayUserMessage(transcript, outcome),
    });
    return NextResponse.json({ scenario: parsePracticeScenario(r.text), focus });
  });
}
