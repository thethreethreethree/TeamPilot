import type { SupabaseClient } from "@supabase/supabase-js";
import { createClient as createServerClient } from "@/lib/supabase/server";
import { BONUSES_BY_ID, SECTIONS, VIOLATIONS_BY_ID, type ElementGrade, type SectionId } from "./rubric";
import type { AggregablePitch } from "./aggregate";
import { contextsOf, type CallModule } from "@/lib/coach/sessionContext";
import { fetchAllPaged, fetchAllPagedResult } from "@/lib/supabase/paginate";

/** The bound on a totals-only read: a whole competition window of the competitors' pitches. */
const TOTALS_ONLY_MAX = 20_000;

/** Pitch ids per child read: short enough for a URL, as hidePhrases.ts and dealSentiment.ts chunk. */
const CHILD_CHUNK = 100;

/**
 * Load a period of scored pitches in the shape the aggregator wants.
 *
 * The missing link between storage and the Breakdown board: `aggregatePitches` has existed, fully
 * tested, with no caller — the same orphan shape the engine had, and worth naming as such rather
 * than quietly wiring up. A31: schema-complete is not built.
 *
 * READ THROUGH THE CALLER'S CLIENT. `pitch_scores` RLS already says who may see which scores (the rep
 * who gave them, or a manager in the same company), so passing the caller's client makes the
 * policy the access rule rather than whatever the route remembered to check. A Bearer caller
 * without it reads as anonymous and gets a confident, empty, wrong aggregate — which on this
 * surface means a rep is shown a zero average for a week they actually worked.
 *
 * NOTHING IS RECOMPUTED. Section totals come from the stored `section_points` verdict, and the
 * bonus and violation breakdowns are read back from `pitch_score_events` at the points the scorer
 * AWARDED, not at rubric face value. Re-deriving either is the defect migration 0254 exists to
 * prevent, and doing it here would corrupt every average on the board rather than one pitch.
 */

const num = (v: unknown): number => (typeof v === "number" ? v : Number(v ?? 0) || 0);

/** Pitches whose section verdict predates 0254 and cannot be aggregated honestly. */
export type PeriodRead = {
  pitches: AggregablePitch[];
  /**
   * Scored before `section_points` existed, so their section totals are unknown.
   *
   * Counted and reported rather than silently included with zeros — a pitch contributing 0 to
   * every section would drag the whole board's section averages down and look like a coaching
   * problem. The board says how many were skipped instead.
   */
  skippedPreVerdict: number;
  /**
   * The read hit its row bound, so these pitches are a TRUNCATION of the period rather than the
   * period itself.
   *
   * Returned as a verdict because the bound is this module's decision: it knows the limit it
   * applied and PostgREST's `max_rows` behind it. A caller computing `pitches.length >= 900` is
   * re-deriving that decision from a constant it had to copy, and would keep answering with the
   * old number the first time the limit moves (§2.2). One route was doing exactly that.
   *
   * What a truncation COSTS depends on the read's order, which is why this says "capped" rather
   * than "wrong": a newest-first read loses the oldest pitches, an `oldestFirst` read loses the
   * newest. Milestones survive it; a leaderboard total does not.
   */
  capped: boolean;
};

export async function readPitchPeriod(
  args: {
    /**
     * REQUIRED when the caller passes a service-role client, and the reason is not style.
     *
     * A caller-scoped client is filtered by RLS, so omitting this is safe there. The service role
     * has no RLS at all: the same query without this filter returns every pitch in every company
     * on the instance, and the leaderboard built from it would rank strangers together. There is
     * no error, no empty result and nothing in a type to catch it — just a board that looks
     * plausible and is a cross-tenant leak.
     */
    companyId?: string;
    /** One rep's board. Omit for the whole company (a manager's team view). */
    repId?: string;
    /**
     * Only these reps' pitches (a competition's two sides, at most 100). Filtering in the query, not after it, keeps the
     * row bound for the people who count: a company-wide read capped at 900 cut a busy team's competition short.
     */
    repIds?: string[];
    /** Inclusive ISO start. Omit for all time. */
    from?: string;
    /** Exclusive ISO end. Omit for no upper bound. */
    to?: string;
    limit?: number;
    /**
     * Read the OLDEST pitches first instead of the newest.
     *
     * The default is newest-first, which is right for a period board: if the cap bites you want
     * this week's pitches, not the first 900 a rep ever recorded. Milestones are the opposite —
     * every one of them is a "first" or an "Nth" — so a newest-first read that hit the cap would
     * date "First pitch" to the 900th-most-recent pitch and be confidently wrong about it.
     */
    oldestFirst?: boolean;
    /**
     * Whose scores (founder 2026-11-22): Sales Coach counts in-person pitches only; Remote Sales its phone and video
     * calls. Defaults to Sales Coach so no existing board can start counting the other module's calls.
     */
    module?: CallModule;
    /**
     * Every pitch in the window, paged (up to TOTALS_ONLY_MAX), with no grades, bonuses or violations read
     * (review 2026-12-20). For a caller that only needs each pitch's total, outcome and qualifying flag — a
     * competition's winner — where the 900-pitch bound settled a month-long contest on its last two days.
     * `limit` is ignored; `capped` still says whether the bound was hit.
     */
    totalsOnly?: boolean;
  },
  client?: SupabaseClient
): Promise<PeriodRead | null> {
  const sb = client ?? (await createServerClient());
  // Bounded well under PostgREST's max_rows of 1,000, so the limit is a real bound and not a
  // number that silently becomes a smaller one.
  const limit = args.totalsOnly ? TOTALS_ONLY_MAX : Math.min(args.limit ?? 500, 900);

  // FILTERS BEFORE order/limit, and this is not style. supabase-js returns a
  // PostgrestTransformBuilder from `.order()`/`.limit()`, and that builder has no `.eq()` — so
  // filtering afterwards throws at runtime. It typechecked only because the injected client is
  // an un-generic SupabaseClient, which loosens these calls to `any`. Found by a test that
  // records which filters were actually applied rather than trusting that they were.
  // pitch_scores_by_channel (0301): the same rows, plus the channel of their session — the one module rule.
  // Built fresh per request: a supabase-js builder mutates in place, so a paged read must not reuse one.
  const build = () => {
    let q = sb
      .from("pitch_scores_by_channel")
      .select("id, rep_id, recorded_at, base, bonus, violations, total, qualifying, not_qualifying_reason, section_points, outcome, rubric_version")
      .in("channel", [...contextsOf(args.module ?? "sales_coach")]);

    if (args.companyId) q = q.eq("company_id", args.companyId);
    if (args.repId) q = q.eq("rep_id", args.repId);
    if (args.repIds) q = q.in("rep_id", args.repIds.length ? args.repIds : ["00000000-0000-0000-0000-000000000000"]);
    if (args.from) q = q.gte("recorded_at", args.from);
    if (args.to) q = q.lt("recorded_at", args.to);
    return q;
  };

  const { data: pitchRows, error } = args.totalsOnly
    ? await fetchAllPagedResult<Record<string, unknown>>(
        (from, to) => build().order("recorded_at", { ascending: args.oldestFirst === true }).order("id").range(from, to),
        { label: "pitch period totals", maxRows: TOTALS_ONLY_MAX },
      )
    : await build().order("recorded_at", { ascending: args.oldestFirst === true }).limit(limit);

  if (error) {
    // Classified, not swallowed. An empty period and a failed read render identically as "0
    // pitches this week", and a rep reading that about a week they worked concludes the product
    // lost their calls.
    // eslint-disable-next-line no-console
    console.error(`[readPitchPeriod] pitch read failed rep=${args.repId ?? "all"}: ${error.message}`);
    return null;
  }

  const rows = pitchRows ?? [];
  if (rows.length === 0) return { pitches: [], skippedPreVerdict: 0, capped: false };

  const ids = args.totalsOnly ? [] : rows.map((r) => r.id as string);

  /*
    CHUNKED AND PAGED (2026-12-10). One `.in()` of up to 900 ids is a ~33 KB URL — past what the codebase elsewhere
    found too long to send (hidePhrases.ts, dealSentiment.ts chunk at 100-150) — and each read stopped at the 1,000-row
    cap with no error: at ~15-30 graded elements a pitch, about 40 pitches already cut the per-element rates short on
    the Breakdown and rubric screens, silently. Now: 100 ids a request, each paged in id order until a short page.
  */
  const chunks: string[][] = [];
  for (let i = 0; i < ids.length; i += CHILD_CHUNK) chunks.push(ids.slice(i, i + CHILD_CHUNK));
  let elementRows: Array<Record<string, unknown>> = [];
  let eventRows: Array<Record<string, unknown>> = [];
  try {
    const [els, evs] = await Promise.all([
      Promise.all(
        chunks.map((chunk) =>
          fetchAllPaged<Record<string, unknown>>(
            (from, to) =>
              sb.from("pitch_score_elements").select("pitch_id, element_id, grade").in("pitch_id", chunk).order("id").range(from, to),
            { label: "pitch_score_elements" },
          ),
        ),
      ),
      Promise.all(
        chunks.map((chunk) =>
          fetchAllPaged<Record<string, unknown>>(
            (from, to) =>
              sb.from("pitch_score_events").select("pitch_id, type, item_id, points").in("pitch_id", chunk).order("id").range(from, to),
            { label: "pitch_score_events" },
          ),
        ),
      ),
    ]);
    elementRows = els.flat();
    eventRows = evs.flat();
  } catch (e) {
    // Also fatal. Continuing without grades produces an aggregate with real section averages and
    // EMPTY per-element rates — a board that looks fully populated while its most actionable half
    // is missing, which is worse than an error because nothing about it looks wrong.
    // eslint-disable-next-line no-console
    console.error(
      `[readPitchPeriod] child read failed rep=${args.repId ?? "all"}: ${e instanceof Error ? e.message : String(e)}`
    );
    return null;
  }

  const elementsByPitch = new Map<string, { elementId: string; grade: ElementGrade }[]>();
  for (const r of elementRows ?? []) {
    const list = elementsByPitch.get(r.pitch_id as string) ?? [];
    list.push({ elementId: r.element_id as string, grade: r.grade as ElementGrade });
    elementsByPitch.set(r.pitch_id as string, list);
  }

  // Bonus and violation totals per pitch, summed per item — the scorer already applied the
  // ceilings and the cap before these rows were written, so summing them reproduces its verdict
  // rather than re-deriving one.
  const bonusesByPitch = new Map<string, Map<string, number>>();
  const violationsByPitch = new Map<string, Map<string, number>>();
  for (const r of eventRows ?? []) {
    const pitchId = r.pitch_id as string;
    const itemId = r.item_id as string;
    if (r.type === "bonus" && BONUSES_BY_ID.has(itemId)) {
      const m = bonusesByPitch.get(pitchId) ?? new Map();
      m.set(itemId, (m.get(itemId) ?? 0) + num(r.points));
      bonusesByPitch.set(pitchId, m);
    } else if (r.type === "violation" && VIOLATIONS_BY_ID.has(itemId)) {
      const m = violationsByPitch.get(pitchId) ?? new Map();
      m.set(itemId, (m.get(itemId) ?? 0) + num(r.points));
      violationsByPitch.set(pitchId, m);
    }
    // `rejected_bonus` is deliberately ignored: it awarded nothing, so counting it would inflate
    // the board's bonus rates with bonuses the rep never received.
  }

  const pitches: AggregablePitch[] = [];
  let skippedPreVerdict = 0;

  for (const r of rows) {
    const id = r.id as string;
    const stored = (r.section_points ?? null) as Record<string, unknown> | null;

    // A pitch scored before 0254 has no section verdict. Including it with zeros would drag every
    // section average down and read as a coaching problem; guessing from element rows would be
    // wrong on any objection-free pitch. Excluded and counted.
    if (!stored && r.qualifying) {
      skippedPreVerdict += 1;
      continue;
    }

    const sectionPoints = Object.fromEntries(
      SECTIONS.map((s) => [s.id, num(stored?.[s.id])])
    ) as Record<SectionId, number>;

    const outcome = r.outcome as string | null;

    pitches.push({
      id: String(r.id),
      repId: (r.rep_id as string | null) ?? undefined,
      recordedAt: (r.recorded_at as string | null) ?? undefined,
      rubricVersion: (r.rubric_version as string | null) ?? undefined,
      score: {
        base: num(r.base),
        bonus: num(r.bonus),
        violations: num(r.violations),
        total: num(r.total),
        qualifying: r.qualifying === true,
        notQualifyingReason: (r.not_qualifying_reason as string | null) ?? null,
        sectionPoints,
        bonusBreakdown: [...(bonusesByPitch.get(id) ?? new Map()).entries()].map(
          ([bonusId, points]) => ({ bonusId, points, capped: false })
        ),
        violationBreakdown: [...(violationsByPitch.get(id) ?? new Map()).entries()].map(
          ([violationId, deduction]) => ({ violationId, deduction, capped: false })
        ),
      },
      elements: elementsByPitch.get(id) ?? [],
      ...(outcome === "sold" || outcome === "follow_up" || outcome === "no_sale"
        ? { outcome }
        : {}),
    });
  }

  // `rows` and not `pitches`: a pre-verdict pitch is skipped AFTER the query, so comparing the
  // mapped array would under-report a read that genuinely filled its limit.
  return { pitches, skippedPreVerdict, capped: rows.length >= limit };
}
