import type { SupabaseClient } from "@supabase/supabase-js";
import { createClient as createServerClient } from "@/lib/supabase/server";
import { readPitchPeriod } from "../pitchScore/readPitchPeriod";
import type { CallModule } from "../sessionContext";
import {
  aggregatePitches,
  computeActivityKpis,
  remoteActivityKpis,
  sumTeamTotals,
  type ActivityKpis,
  type PeriodAggregate,
} from "../pitchScore/aggregate";
import { lowestSection, SECTIONS, PRIZE_ELIGIBLE_MIN_PITCHES, type SectionId } from "../pitchScore/rubric";
import {
  sectionBars,
  priorityCards,
  rankReps,
  prizeEligibleCount,
  type RepRow,
  type SectionBar,
  type PriorityCard,
  type BriefTheme,
} from "./teamAssessment";

/**
 * The Coach Assessment manager dashboard's read — guide Step 3, items 1, 2, 3, 5 and 6.
 *
 * ALMOST NOTHING IS COMPUTED HERE. Every number already has an owner and this assembles them:
 *
 *   · `readPitchPeriod` + `aggregatePitches` — the per-rep score picture, the same pair the rep's
 *     own Breakdown board uses, so a manager and a rep looking at one period cannot see different
 *     section averages.
 *   · `computeActivityKpis` — doors, presentations, sold and the two ratios. It also encodes the
 *     founder's 2026-09-11 definition of a presentation (doors spoken to, NOT recorded pitches),
 *     which the build guide still lists as an open decision. The product decided; this consumes
 *     the decision rather than re-opening it.
 *   · `sumTeamTotals` — the roll-up, written so the launch checklist's "rep totals sum to team
 *     totals" holds by construction rather than by coincidence.
 *   · `lowestSection` — by percentage of max (C1), never a Math.min over six averages.
 *
 * The one thing this module does own is the SHAPE: which reads happen, in what order, and what a
 * failure in each costs.
 *
 * DOORS COME FROM `rep_kpi_daily`, which is a VIEW over `door_knocks` grouped by
 * (company, rep, local_date) with `security_invoker = on`. A physical `rep_activity` table was
 * written for this and deleted before it shipped: the view has a superset of its columns and
 * cannot go stale, so the table would have been a cache of a live view over the same rows.
 */

export type RepDetail = {
  aggregate: PeriodAggregate;
  kpis: ActivityKpis;
};

export type TeamAssessment = {
  period: { from: string | null; to: string | null };
  team: {
    aggregate: PeriodAggregate;
    kpis: ActivityKpis;
    totalPoints: number;
    counted: number;
    pitchesTotal: number;
    prizeEligible: number;
    repCount: number;
    minPitchesForPrize: number;
  };
  bars: SectionBar[];
  priorities: PriorityCard[];
  reps: RepRow[];
  /** Per-rep detail, keyed by rep id — the Overview tab's numbers. */
  detail: Record<string, RepDetail>;
  /** The read hit its bound, so the period is partly covered. Reported, never inferred. */
  capped: boolean;
  /**
   * Scored pitches with no rep attached, excluded from every figure above.
   *
   * Zero in practice; surfaced because the alternative to reporting them is folding them into a
   * team average where they would break the sum-to-rows identity with nothing on screen saying so.
   */
  unattributed: number;
};

type DailyKpiRow = {
  rep_id: string;
  doors_knocked: number | string;
  sold: number | string;
  no_answer: number | string;
};

const num = (v: unknown): number => (typeof v === "number" ? v : Number(v ?? 0) || 0);

/**
 * Load everything the dashboard draws, for one company and one period.
 *
 * READ THROUGH THE CALLER'S CLIENT. `pitch_scores` and `rep_kpi_daily` are both RLS-scoped to
 * "own row or company manager", so passing the caller's client makes the policy the access rule.
 * A rep who reaches this route gets their own figures presented as a one-person team, which is
 * harmless and honest; a manager gets the company. There is no second access check here to drift
 * from the first (§2.2).
 */
/** Rows per read of rep_kpi_daily: the database's own cap, so a full page means there may be more. */
const DAILY_PAGE = 1000;

export async function readTeamAssessment(
  args: {
    companyId: string;
    from?: string;
    /**
     * The first LOCAL date whose doors count (YYYY-MM-DD), when the caller knows the viewer's day (2026-12-10). Cutting
     * `from` (a rolling UTC instant) to a date counted yesterday's doors in "Day" and eight days in "Week" during US
     * working hours, so the board disagreed with the rep's own Today's Metrics (periodStartLocal). Absent → as before.
     */
    doorsFrom?: string;
    to?: string;
    /**
     * Which calls count (2026-12-18). Remote Sales → phone and video pitches only, and no door logs: a door is not a
     * phone call, and a door-only rep is not on the Remote Sales board. Absent → Sales Coach, as before.
     */
    module?: CallModule;
    /** The brief's themes, already loaded by the caller — this module does not generate them. */
    themes?: readonly BriefTheme[];
    /** One line per rep from the brief, keyed by rep NAME as the brief writes it. */
    focusByName?: ReadonlyMap<string, string>;
    nameByRep?: ReadonlyMap<string, string>;
    /**
     * Only these reps count, in the rows AND the team totals (2026-12-24, cross-examination C9). A team lead on the
     * reporting tree sees their own reps; before, only the names were limited, so the totals and nameless rows covered
     * the whole company. Absent → every rep with a pitch or a door log, as before.
     */
    repIds?: readonly string[];
    limit?: number;
  },
  db?: SupabaseClient
): Promise<TeamAssessment | null> {
  const supabase = db ?? (await createServerClient());

  // 900, not the 500 default — the same bound the leaderboard and breakdown routes use. A team
  // period is the largest read in the product and truncating it silently would make every average
  // on the page a partial one.
  const read = await readPitchPeriod(
    {
      companyId: args.companyId,
      ...(args.from ? { from: args.from } : {}),
      ...(args.to ? { to: args.to } : {}),
      ...(args.module ? { module: args.module } : {}),
      limit: args.limit ?? 900,
    },
    supabase
  );
  if (read === null) return null;

  // Doors and sold, from the view: one row per rep per day, read in pages (2026-12-10). A single read stops at the
  // database's 1,000-row cap (supabase/config.toml max_rows) with no error, so "All time" for 15 reps over 70 days
  // silently undercounted Doors, Sold and Close %. Ordered, so the pages neither skip nor repeat a row.
  const dailyData: DailyKpiRow[] = [];
  for (let offset = 0; args.module !== "remote_sales"; offset += DAILY_PAGE) {
    let dailyQ = supabase
      .from("rep_kpi_daily")
      .select("rep_id, doors_knocked, sold, no_answer, local_date")
      .eq("company_id", args.companyId);
    const doorsFrom = args.doorsFrom ?? args.from?.slice(0, 10);
    if (doorsFrom) dailyQ = dailyQ.gte("local_date", doorsFrom);
    if (args.to) dailyQ = dailyQ.lte("local_date", args.to.slice(0, 10));
    const { data: page, error: dailyError } = await dailyQ
      .order("local_date", { ascending: true })
      .order("rep_id", { ascending: true })
      .range(offset, offset + DAILY_PAGE - 1);
    // Not "nobody knocked a door" (2026-11-23): a failed read would show every rep at 0 doors and 0 sold, and drop the
    // reps who only knocked. The page's "could not load" (null) is the honest answer.
    if (dailyError) {
      console.error(`[readTeamAssessment] rep_kpi_daily read failed company=${args.companyId}: ${dailyError.message}`);
      return null;
    }
    const rows = (page ?? []) as DailyKpiRow[];
    dailyData.push(...rows);
    if (rows.length < DAILY_PAGE) break;
  }

  const allowed = args.repIds ? new Set(args.repIds) : null;
  const activityByRep = new Map<string, { doors: number; sold: number; noAnswer: number }>();
  for (const row of (dailyData ?? []) as DailyKpiRow[]) {
    if (allowed && !allowed.has(row.rep_id)) continue;
    const cur = activityByRep.get(row.rep_id) ?? { doors: 0, sold: 0, noAnswer: 0 };
    cur.doors += num(row.doors_knocked);
    cur.sold += num(row.sold);
    cur.noAnswer += num(row.no_answer);
    activityByRep.set(row.rep_id, cur);
  }

  // Group the period's pitches by rep. Every rep with EITHER a scored pitch or door activity
  // appears — a rep who knocked all week and recorded nothing is exactly who a manager needs to
  // see, and dropping them because they have no Pitch Score would hide that.
  const pitchesByRep = new Map<string, typeof read.pitches>();
  let unattributed = 0;
  for (const p of read.pitches) {
    // Outside the given reps (a team lead's tree): not this board's, so neither a row nor "unattributed".
    if (allowed && !(p.repId && allowed.has(p.repId))) continue;
    // `repId` is optional on AggregablePitch. A pitch without one cannot be attributed to a row
    // in the reps table — it is counted here and reported rather than silently folded into the
    // team totals, because a team average that includes pitches no rep is charged with would not
    // reconcile against the sum of its rows, and the launch checklist requires that it does.
    if (!p.repId) {
      unattributed++;
      continue;
    }
    const list = pitchesByRep.get(p.repId) ?? [];
    list.push(p);
    pitchesByRep.set(p.repId, list);
  }
  const repIds = [...new Set([...pitchesByRep.keys(), ...activityByRep.keys()])];

  const detail: Record<string, RepDetail> = {};
  const perRepForTotals: Array<{ totalPoints: number; counted: number; kpis: ActivityKpis }> = [];
  const rows: RepRow[] = [];

  for (const repId of repIds) {
    const aggregate = aggregatePitches(pitchesByRep.get(repId) ?? []);
    const act = activityByRep.get(repId) ?? { doors: 0, sold: 0, noAnswer: 0 };
    // Remote Sales: no door logs; the figures come from the rep's calls (remoteActivityKpis, 2026-12-23).
    const kpis = args.module === "remote_sales" ? remoteActivityKpis(pitchesByRep.get(repId) ?? []) : computeActivityKpis({
      doorsKnocked: act.doors,
      // The founder's 2026-09-11 definition, consumed rather than restated.
      doorsSpokenTo: Math.max(0, act.doors - act.noAnswer),
      sold: act.sold,
      recordedPitches: aggregate.pitchesTotal,
    });

    detail[repId] = { aggregate, kpis };
    perRepForTotals.push({ totalPoints: aggregate.totalPoints, counted: aggregate.counted, kpis });

    const worst = aggregate.counted > 0 ? lowestSection(aggregate.sectionAverages) : null;
    const name = args.nameByRep?.get(repId) ?? null;
    rows.push({
      repId,
      fullName: name,
      avgPitchScore: aggregate.avgPitchScore,
      band: null, // the surface consumes bands.ts; a band computed here would be a second copy
      totalPoints: aggregate.totalPoints,
      doors: kpis.doorsKnocked,
      presentations: kpis.presentations,
      sold: kpis.sold,
      closeRate: kpis.closeRate === null ? null : Math.round(kpis.closeRate * 1000) / 10,
      lowestSection: worst,
      lowestSectionLabel: worst ? SECTIONS.find((s) => s.id === worst)?.label ?? null : null,
      // Matched on the name the brief used, which is how the brief itself keys repFocus.
      focus: (name && args.focusByName?.get(name)) ?? null,
    });
  }

  const totals = sumTeamTotals(perRepForTotals);
  // Aggregated over the ATTRIBUTED pitches only, which is the same set the rep rows are built
  // from. Using `read.pitches` here instead would make the team average include pitches that
  // appear in no row, and the checklist's "rep totals sum to team totals" would quietly fail.
  const attributed = [...pitchesByRep.values()].flat();
  const teamAggregate = aggregatePitches(attributed);
  const bars = sectionBars(teamAggregate.sectionAverages as Record<SectionId, number>);

  return {
    period: { from: args.from ?? null, to: args.to ?? null },
    team: {
      aggregate: teamAggregate,
      kpis: args.module === "remote_sales" ? remoteActivityKpis(attributed) : computeActivityKpis({
        doorsKnocked: totals.doorsKnocked,
        doorsSpokenTo: Math.max(
          0,
          totals.doorsKnocked - [...activityByRep.values()].reduce((s, a) => s + a.noAnswer, 0)
        ),
        sold: totals.sold,
        recordedPitches: teamAggregate.pitchesTotal,
      }),
      totalPoints: totals.totalPoints,
      counted: totals.counted,
      pitchesTotal: teamAggregate.pitchesTotal,
      prizeEligible: prizeEligibleCount(
        Object.values(detail).map((d) => d.aggregate),
        PRIZE_ELIGIBLE_MIN_PITCHES
      ),
      repCount: repIds.length,
      minPitchesForPrize: PRIZE_ELIGIBLE_MIN_PITCHES,
    },
    bars,
    priorities: priorityCards(args.themes ?? [], bars),
    reps: rankReps(rows),
    detail,
    capped: read.capped,
    unattributed,
  };
}
