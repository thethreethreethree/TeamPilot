import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { fetchAllPagedResult } from "@/lib/supabase/paginate";
import { hiddenInCompanyFrom } from "@/lib/coach/remote/hidePhrases";
import { NORM_DAYS, teamNorms } from "@/lib/coach/remote/teamNorms";
import type { StatRow } from "@/lib/coach/remote/teamStats";

/**
 * GET /api/coach/remote/team-norms — the company's own call-stat norms for the stat strip (C-CI-72; teamNorms.ts): the
 * team's average and the top performers' average over the last 30 days of phone/video calls. Averages only, never a
 * name or a single person's numbers (the minimum group sizes are in teamNorms). Read with the service role because a
 * rep's RLS shows only their own rows; every read is pinned to the caller's company, and calls hidden from the caller
 * (0337 company phrases, 0418 private marks; hiddenInCompanyFrom) are left out, as their RLS would. A failed read is a
 * 500, never "no norms".
 */
const DAY = 86_400_000;

export async function GET(req: NextRequest) {
  const limited = rateLimit(req, { id: "remote-team-norms", windowMs: 60_000, max: 30 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const since = new Date(Date.now() - NORM_DAYS * DAY).toISOString();
  const admin = createAdminClient();
  type R = {
    session_id: string; rep_id: string; transcript_version: number; talk_ratio_time: number | null; longest_rep_monologue_ms: number | null;
    longest_customer_story_ms: number | null; interactivity: number | null; patience_ms: number | null; rep_questions_per_hour: number | null; rep_wpm: number | null;
  };
  const stats = await fetchAllPagedResult<R>(
    (from, to) =>
      admin
        .from("session_interaction_stats")
        .select("session_id, rep_id, transcript_version, talk_ratio_time, longest_rep_monologue_ms, longest_customer_story_ms, interactivity, patience_ms, rep_questions_per_hour, rep_wpm, coaching_sessions!inner(started_at, context)")
        .eq("company_id", ctx.companyId)
        .gte("coaching_sessions.started_at", since)
        .in("coaching_sessions.context", ["phone", "video"])
        .order("id", { ascending: true })
        .range(from, to),
    { label: "team-norms stats", maxRows: 50_000 },
  );
  const scores = await fetchAllPagedResult<{ rep_id: string; session_id: string | null; total: number | string }>(
    (from, to) =>
      admin
        .from("pitch_scores_by_channel")
        .select("rep_id, session_id, total")
        .eq("company_id", ctx.companyId)
        .in("channel", ["phone", "video"])
        .gte("recorded_at", since)
        .order("id", { ascending: true })
        .range(from, to),
    { label: "team-norms scores", maxRows: 50_000 },
  );
  if (stats.error || scores.error) {
    console.error(`[team-norms] read failed company=${ctx.companyId}: ${(stats.error ?? scores.error)?.message}`);
    return NextResponse.json({ error: "Couldn't load the team's numbers." }, { status: 500 });
  }
  let hidden: Set<string>;
  try {
    hidden = await hiddenInCompanyFrom(admin, ctx.companyId, ctx.userId);
  } catch (e) {
    console.error(`[team-norms] hidden check failed company=${ctx.companyId}: ${e instanceof Error ? e.message : String(e)}`);
    return NextResponse.json({ error: "Couldn't load the team's numbers." }, { status: 500 });
  }
  const num = (v: unknown) => (v == null ? null : Number(v));
  const rows: StatRow[] = (stats.data ?? []).filter((r) => !hidden.has(String(r.session_id))).map((r) => ({
    sessionId: String(r.session_id),
    repId: String(r.rep_id),
    version: Number(r.transcript_version),
    talkRatioTime: num(r.talk_ratio_time),
    longestRepMonologueMs: num(r.longest_rep_monologue_ms),
    longestCustomerStoryMs: num(r.longest_customer_story_ms),
    interactivity: num(r.interactivity),
    patienceMs: num(r.patience_ms),
    repQuestionsPerHour: num(r.rep_questions_per_hour),
    repWpm: num(r.rep_wpm),
  }));
  return NextResponse.json({ days: NORM_DAYS, ...teamNorms(rows, (scores.data ?? []).filter((s) => !s.session_id || !hidden.has(String(s.session_id))).map((s) => ({ repId: String(s.rep_id), total: Number(s.total) }))) });
}
