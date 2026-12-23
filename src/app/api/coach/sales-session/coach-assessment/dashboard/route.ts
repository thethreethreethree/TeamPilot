import { NextRequest, NextResponse } from "next/server";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { rateLimit } from "@/lib/api/rateLimit";
import { requireSalesCoachManager } from "@/lib/api/requireSalesCoachManager";
import { getLatestTeamBrief } from "@/lib/coach/v5/teamTrainingBrief";
import { readTeamAssessment } from "@/lib/coach/assessment/readTeamAssessment";
import type { BriefTheme } from "@/lib/coach/assessment/teamAssessment";
import { readReviewFlags } from "@/lib/coach/assessment/reviewFlags";
import { treeFilterRepsChecked } from "@/lib/api/treeAccess";
import { periodStartLocal } from "@/lib/coach/doorlog/period";
import { isRealDay } from "@/lib/datetime/isoDay";
import { fetchAllPagedResult } from "@/lib/supabase/paginate";

/**
 * GET /api/coach/sales-session/coach-assessment/dashboard?period=day|week|month|all
 *
 * The Coach Assessment manager dashboard (guide Step 3). One period toggle governs the whole
 * page, which is the guide's own framing: *"Everything on the page follows one Day / Week /
 * Month / All time toggle in the header."*
 *
 * MANAGER-GATED, and here the gate is real rather than advisory. Pattern Interrupt's team scope
 * could be left to RLS because a rep asking for the team simply gets themselves. This page is
 * different: it exists to compare reps, and the name lookup below is a cross-person read. So the
 * manager check decides whether the route answers at all.
 *
 * DEGRADES RATHER THAN FAILS on the brief. The priority cards are the only part that needs it,
 * and a brief that has not been generated yet is the normal state of a new company — the page
 * renders its team numbers and says the cards need a brief, instead of 500-ing on a section a
 * manager did not come for.
 */
export async function GET(req: NextRequest) {
  const limited = rateLimit(req, { id: "coach-assessment-dashboard", windowMs: 60_000, max: 60 });
  if (limited) return limited;

  const manager = await requireSalesCoachManager(req);
  if (!manager) {
    return NextResponse.json({ error: "Managers only." }, { status: 403 });
  }

  const supabase = callerScopedDb(req) ?? (await createClient());
  const raw = req.nextUrl.searchParams.get("period") ?? "week";
  const period = (["day", "week", "month", "all"] as const).includes(raw as never)
    ? (raw as "day" | "week" | "month" | "all")
    : "week";
  // Remote Sales → Calls in Coaching (founder's Coaching mode edits, 2026-12-18: "the manager dashboard metrics for
  // reps"): the same board over phone and video calls only. Anything else is the in-person board, as before.
  const remote = req.nextUrl.searchParams.get("module") === "remote_sales";

  const from = periodStart(period, new Date());
  /*
    THE DOORS USE THE VIEWER'S DAY (2026-12-10). The board sends its local date; the door window is then the same one
    the rep's Today's Metrics uses (periodStartLocal: today, 6 or 29 days back). A missing or implausible date (more
    than a day from the server's) keeps the old rolling cut rather than trusting it.
  */
  const today = req.nextUrl.searchParams.get("today");
  const plausibleToday =
    isRealDay(today) && Math.abs(Date.parse(`${today}T12:00:00Z`) - Date.now()) < 36 * 3_600_000
      ? today
      : null;
  const doorsFrom =
    plausibleToday && period !== "all"
      ? periodStartLocal(period === "month" ? "month" : period === "week" ? "week" : "day", plausibleToday) ?? undefined
      : undefined;

  // Names and the existing coaching grade, for the reps table. Scoped to this company and read
  // with the service role because a manager must see reps who have not scored a pitch yet —
  // exactly the people the board is for — and those reps have no row the caller-scoped read
  // would return.
  const admin = createAdminClient();
  // Paged (2026-12-16): one read stopped at 1000 members.
  const { data: profiles, error: profilesErr } = await fetchAllPagedResult(
    (from, to) => admin.from("profiles").select("id, full_name").eq("company_id", manager.companyId).eq("status", "active").order("id").range(from, to),
    { label: "coach assessment roster" },
  );
  // A failed read is not an empty or foreign result (review 2026-12-14): it answered as not on your team or no one.
  if (profilesErr) throw new Error(`[coach/sales-session/coach-assessment/dashboard] profiles read failed: ${profilesErr.message}`);

  // Reporting tree (RSS Phase 0 step 8): the roster is read with the service role, so only the people this
  // manager may see are kept. Not on the tree yet → everyone, as today.
  // A failed tree check is not "nobody on your team" (review 2026-12-14): the checked form, and a 503 to retry instead of an empty view.
  const treeIds = await treeFilterRepsChecked(req, (profiles ?? []).map((p) => String(p.id)));
  if (treeIds === null) return NextResponse.json({ error: "Couldn't check your team right now. Try again." }, { status: 503 });
  const visibleIds = new Set(treeIds);
  const nameByRep = new Map<string, string>();
  for (const p of profiles ?? []) {
    if (p.full_name && visibleIds.has(String(p.id))) nameByRep.set(String(p.id), String(p.full_name));
  }

  // The brief, for the three priority cards and each rep's one focus. Best-effort.
  let themes: BriefTheme[] = [];
  const focusByName = new Map<string, string>();
  let briefGeneratedAt: string | null = null;
  // A failed read is not "no brief yet": that empty state sends a manager to rebuild (a paid run) a brief that exists.
  let briefFailed = false;
  try {
    const cached = await getLatestTeamBrief(manager.companyId);
    if (cached && cached.result.ok) {
      themes = cached.result.brief.themes.map((t) => ({ title: t.title, why: t.why }));
      for (const r of cached.result.brief.repFocus) focusByName.set(r.rep, r.focus);
      briefGeneratedAt = cached.generatedAt;
    }
  } catch (e) {
    briefFailed = true;
    console.error(
      `[coach-assessment-dashboard] brief read failed company=${manager.companyId}: ${e instanceof Error ? e.message : String(e)}`
    );
  }

  const assessment = await readTeamAssessment(
    {
      companyId: manager.companyId,
      ...(from ? { from } : {}),
      ...(doorsFrom ? { doorsFrom } : {}),
      ...(remote ? { module: "remote_sales" as const } : {}),
      themes,
      focusByName,
      nameByRep,
      // A lead on the reporting tree: their reps only, in the totals as well as the names (C9, 2026-12-24). Only when
      // the tree narrowed the roster, so an admin's board still counts a rep who has since left.
      ...(treeIds.length < (profiles ?? []).length ? { repIds: treeIds } : {}),
    },
    supabase
  );

  /**
   * The rubric's one escalated violation — "Needs your attention", item one.
   *
   * BEST-EFFORT, and distinguishable from empty. `null` means the read failed and the board says
   * so; `[]` means a human has dealt with every flag, which is a finding worth showing. Drawing a
   * failed read as an empty queue would tell a manager nobody has been rude this week, which is
   * the one wrong answer on this card.
   */
  let reviewFlagPage = null;
  try {
    reviewFlagPage = await readReviewFlags(
      { companyId: manager.companyId, nameByRep },
      supabase
    );
  } catch (e) {
    console.error(
      `[coach-assessment-dashboard] review flags failed company=${manager.companyId}: ${e instanceof Error ? e.message : String(e)}`
    );
  }

  if (assessment === null) {
    // Never an empty team. A dashboard of zeros about a week the team worked is the confident-zero
    // this codebase has an invariant against, and on this page it would read as a performance
    // collapse rather than as a failed read.
    return NextResponse.json({ error: "Could not load the team's figures." }, { status: 500 });
  }

  // Spread FIRST, then the toggle — `assessment.period` is the {from,to} window and this one is
  // the toggle's name. Two different things that were briefly one key, which typescript caught.
  const { period: window, ...rest } = assessment;
  // 0406 (Gong F15.12): scores the company's visibility setting hides from this manager — counted by the database
  // from the one decision, so the board says so instead of reading them as no pitches. Null = couldn't count.
  let hiddenBySetting: number | null = null;
  {
    const { data: n, error: hErr } = await admin.rpc("rss_pitches_hidden_by_setting", { p_viewer: manager.userId, p_company: manager.companyId, p_from: from ?? null, p_remote: remote });
    if (hErr) console.error(`[coach-assessment-dashboard] hidden count failed company=${manager.companyId}: ${hErr.message}`);
    else hiddenBySetting = Number(n) || 0;
  }

  return NextResponse.json({
    ...rest,
    hiddenBySetting,
    period,
    window,
    /** Null when no brief exists yet — the surface says so rather than drawing three empty cards. */
    briefGeneratedAt,
    /** True when the brief couldn't be read — the board says so instead of "no brief yet". */
    briefFailed,
    /**
     * Rude-or-dismissive flags awaiting a human. `null` = the read failed, `[]` = none outstanding.
     * The board must keep those apart; they render identically and mean opposite things.
     */
    reviewFlags: reviewFlagPage?.flags ?? null,
    /**
     * How many are outstanding in total, which is not the length of the list above when there are
     * more than a page of them.
     *
     * A SECOND FIELD RATHER THAN A CHANGED SHAPE, deliberately. Turning `reviewFlags` into
     * `{flags,total}` would hand a browser still holding this morning's bundle an object where it
     * expects an array, and `flags.length` on an object is the crash that took three surfaces down
     * today. An old client ignores a field it has never heard of.
     */
    reviewFlagsTotal: reviewFlagPage?.total ?? null,
  });
}

/**
 * Period start, matching the rep boards' toggle so a manager and a rep mean the same "this week".
 *
 * Undefined for "all time", which has no start — and `readPitchPeriod` treats an absent `from` as
 * unbounded, so the two agree without a special case.
 */
function periodStart(period: "day" | "week" | "month" | "all", now: Date): string | undefined {
  if (period === "all") return undefined;
  const days = { day: 1, week: 7, month: 30 }[period];
  return new Date(now.getTime() - days * 24 * 60 * 60 * 1000).toISOString();
}
