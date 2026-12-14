import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { deriveDailySalesGoal, type GoalBasis } from "./deriveGoal";
import { fetchAllPagedResult } from "@/lib/supabase/paginate";
import { calculateDayTarget, type DayTarget } from "./dayTarget";

/**
 * Door home screen — the read layer that feeds the pure engine (Phase 04). It reads the manager-set goal,
 * computes the rep's 30-day close/contact ratios from the EXISTING door_knocks + pitches (INSPECTION.md Q2 —
 * no new activity table), calls calculateDayTarget, and FREEZES the result for the rep's local day (03/05 —
 * a target that moves during the day rewards stopping, so it is computed once at the first open and stored).
 *
 * Uses the CALLER-SCOPED db (RLS: a rep sees/writes only their own; a same-company manager can read). The
 * All three figures now come from door_knocks.local_date (the rep's sales day). Presentations were read
 * from pitches.recorded_at until 11 September 2026, and that mixed-source note used to end "noted so it is
 * not mistaken for a bug" — it WAS a bug in everything but the arithmetic: a door logged as sold without a
 * recording counted as a sale and as no presentation, so the funnel could show nine sales from zero
 * presentations, which it did, on the founder's own screen.
 */

export const WINDOW_DAYS = 30;
export const QUALIFY_MIN_PRESENTATIONS = 10; // one sale is not a ratio, and a handful of presentations isn't either
export const QUALIFY_MIN_SALES = 1;

export type DayTargetView = DayTarget & {
  salesGoal: number | null; // null when the manager hasn't set one → the empty state, not a fabricated target
  closeRatio: number | null;
  contactRatio: number | null;
  /** Manager-set dollar value per sale, in CENTS (0248). null → the cash box degrades to "sales to goal"
   *  rather than fabricating $0 (§3.4). Read LIVE (not frozen) — it's a display rate, not a target. */
  saleValueCents: number | null;
  qualified: boolean;
  frozen: boolean; // true when returned from the stored (already-frozen) row
  /**
   * Where the goal came from: a manager, or which derivation.
   *
   * The rep is owed the reason a target is what it is. A figure with no visible
   * derivation is indistinguishable from one somebody guessed.
   */
  goalBasis: GoalBasis | "manager" | "rep" | null;
};

/*
 * THE EMPTY STATE IS GONE, and its removal is the point rather than a tidy-up.
 *
 * `EMPTY_NO_GOAL` existed for the case "no manager has set a goal", which was
 * every rep in the company, forever, because nobody ever set one. The goal is
 * derived now, so there is no longer a path that reaches this and the linter
 * said so - which is the honest signal that the branch is really gone rather
 * than merely unlikely.
 *
 * The screen's no-goal panel still exists in the app and is still reachable: a
 * 503 before migration 0247 is answered by the route, not here.
 */

function windowStart(localDate: string): string {
  const d = new Date(`${localDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - (WINDOW_DAYS - 1));
  return d.toISOString().slice(0, 10);
}

/**
 * The day target, with the rep's own goal for today applied when they set one (0455, 2026-12-08).
 *
 * The founder's choice ("Rep sets today only"): a rep may set their sales goal for today; tomorrow the manager's or
 * the derived goal applies again. The frozen row is never edited — the day's frozen RATIOS are kept (so the target
 * still can't drift with the day's results) and only the goal is the rep's. The latest choice for the day wins.
 */
export async function getOrFreezeDayTarget(args: {
  db: SupabaseClient;
  repId: string;
  companyId: string;
  localDate: string;
}): Promise<DayTargetView> {
  const base = await frozenOrNewDayTarget(args);
  const { data: choice, error } = await args.db
    .from("rep_day_goal_choices")
    .select("sales_goal")
    .eq("rep_id", args.repId)
    .eq("local_date", args.localDate)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) {
    // Before 0455 is applied there is no table: the day works exactly as before. Any other failure is thrown, so a
    // rep who set a goal is never silently shown the other one.
    const missing =
      error.code === "42P01" ||
      error.code === "PGRST205" ||
      /rep_day_goal_choices.*(does not exist|schema cache)/.test(error.message ?? "");
    if (missing) return base;
    throw error;
  }
  const goal = (choice?.sales_goal as number | null | undefined) ?? null;
  if (goal == null || goal <= 0) return base;
  const target = calculateDayTarget({
    salesGoal: goal,
    closeRatio: base.closeRatio,
    contactRatio: base.contactRatio,
    qualified: base.qualified,
  });
  return { ...base, ...target, salesGoal: goal, goalBasis: "rep" };
}

/** Read the frozen day target for the rep's local day, or compute + freeze it on first open. */
async function frozenOrNewDayTarget(args: {
  db: SupabaseClient;
  repId: string;
  companyId: string;
  localDate: string; // 'YYYY-MM-DD', the rep's local sales day (computeLocalSalesDate)
}): Promise<DayTargetView> {
  const { db, repId, companyId, localDate } = args;

  // The manager-set goal row FIRST — it carries both the daily goal and the $-per-sale value the cash box needs.
  // select("*") not a named projection so a pre-0248 DB (sale_value_cents not yet added) doesn't error (A34); the
  // column reads as undefined and the cash box degrades to "sales to goal". Read LIVE on every open (not frozen)
  // because it's a display rate the manager may change intra-day — unlike the targets, which freeze.
  const { data: goalRow, error: goalError } = await db
    .from("rep_daily_sales_goal")
    .select("*")
    .eq("rep_id", repId)
    .maybeSingle();
  // FAIL, DON'T FREEZE (2026-11-23). Every read below feeds a target that is FROZEN for the whole day. A swallowed error
  // here froze a derived goal in place of the manager's; a swallowed count froze a starter target computed from zeros.
  // The database error is thrown as-is so the route's migration guard (code/message) still recognises a missing table.
  if (goalError) throw goalError;
  const salesGoal = (goalRow?.sales_goal as number | null) ?? null;
  const saleValueCents = (goalRow?.sale_value_cents as number | null | undefined) ?? null;

  // 1. Already frozen for today → return it unchanged (never recompute intra-day), with the LIVE $-per-sale.
  const { data: frozen, error: frozenError } = await db
    .from("rep_day_target")
    .select("doors_target, presentations_target, sold_target, used_starter, sales_goal, close_ratio, contact_ratio")
    .eq("rep_id", repId)
    .eq("local_date", localDate)
    .maybeSingle();
  if (frozenError) throw frozenError;
  if (frozen) {
    return {
      doorsTarget: frozen.doors_target as number,
      presentationsTarget: frozen.presentations_target as number,
      soldTarget: frozen.sold_target as number,
      usedStarter: Boolean(frozen.used_starter),
      salesGoal: (frozen.sales_goal as number | null) ?? null,
      closeRatio: (frozen.close_ratio as number | null) ?? null,
      contactRatio: (frozen.contact_ratio as number | null) ?? null,
      saleValueCents,
      qualified: !frozen.used_starter,
      frozen: true,
      // A frozen row does not record WHY the goal was what it was. It reports
      // the manager's row when one exists now, and otherwise says nothing rather
      // than inventing a derivation it cannot check.
      goalBasis: salesGoal != null && salesGoal > 0 ? "manager" : null,
    };
  }

  // 2. The 30-day record. Read BEFORE the goal is settled, because when no
  //    manager has set one the goal is DERIVED from exactly these numbers.
  const since = windowStart(localDate);
  const [doorsRes, soldRes, presRes, daysRes] = await Promise.all([
    db.from("door_knocks_live").select("id", { count: "exact", head: true }).eq("rep_id", repId).gte("local_date", since).lte("local_date", localDate),
    db.from("door_knocks_live").select("id", { count: "exact", head: true }).eq("rep_id", repId).eq("outcome", "sold").gte("local_date", since).lte("local_date", localDate),
    // A presentation is a door where somebody was actually spoken to — every outcome but `no_answer`
    // (founder, 11 September 2026). It was `pitches` (recorded audio), which measured the middle of
    // the funnel from a different table than its two ends and let a sold door count as zero
    // presentations. See the route's note for the screenshot that surfaced it and why the door
    // target is almost unmoved by the change.
    db.from("door_knocks_live").select("id", { count: "exact", head: true }).eq("rep_id", repId).neq("outcome", "no_answer").gte("local_date", since).lte("local_date", localDate),
    // The DAYS THE REP ACTUALLY WORKED, not the window length. Dividing by 30
    // when somebody worked five days hands them a goal a sixth of what they can
    // do, and they would meet it before lunch on day one.
    // Paged (review 2026-12-14): one row per knock stopped at PostgREST's 1000 cap, so a rep doing 80 doors a day read
    // ~13 worked days of 30 and their derived goal more than doubled — then froze for the day.
    fetchAllPagedResult<{ local_date: string }>(
      (f, t) => db.from("door_knocks_live").select("id, local_date").eq("rep_id", repId).gte("local_date", since).lte("local_date", localDate).order("local_date").order("id").range(f, t),
      { label: "worked days" },
    ),
  ]);
  const countError = [doorsRes, soldRes, presRes, daysRes].find((r) => r.error)?.error;
  if (countError) throw countError;
  const doors = doorsRes.count ?? 0;
  const sold = soldRes.count ?? 0;
  const presentations = presRes.count ?? 0;
  const activeDays = new Set(
    ((daysRes.data ?? []) as { local_date: string }[]).map((r) => r.local_date),
  ).size;

  const closeRatio = presentations > 0 ? sold / presentations : null;
  const contactRatio = doors > 0 ? presentations / doors : null;
  const qualified = presentations >= QUALIFY_MIN_PRESENTATIONS && sold >= QUALIFY_MIN_SALES;

  /*
   * 3. THE GOAL. A manager's row still wins where one exists - a human deciding
   *    a person's target is not something to take away. Where none exists the
   *    goal is DERIVED rather than left blank, which is the change the founder
   *    asked for: the screen used to show "No daily goal set yet" and nothing
   *    else, for every rep in a company that has never set one.
   */
  const derived = salesGoal == null || salesGoal <= 0
    ? deriveDailySalesGoal({ sold, presentations, doors, activeDays })
    : null;
  const effectiveGoal = derived ? derived.goal : (salesGoal as number);
  const goalBasis: GoalBasis | "manager" = derived ? derived.basis : "manager";

  const target = calculateDayTarget({ salesGoal: effectiveGoal, closeRatio, contactRatio, qualified });

  // 4. Freeze it for today. Insert-only + PK(rep_id, local_date): a concurrent second open just no-ops.
  await db
    .from("rep_day_target")
    .insert({
      rep_id: repId,
      local_date: localDate,
      company_id: companyId,
      sales_goal: effectiveGoal,
      close_ratio: closeRatio,
      contact_ratio: contactRatio,
      doors_target: target.doorsTarget,
      presentations_target: target.presentationsTarget,
      sold_target: target.soldTarget,
      used_starter: target.usedStarter,
    })
    .then(
      // A duplicate (23505, already frozen by a racing open) is fine; anything else leaves today unfrozen, so the
      // target is recomputed on the next open — logged so that is visible (review 2026-12-14).
      (r) => {
        const error = r?.error;
        if (error && error.code !== "23505") console.error(`[day target] not frozen rep=${repId} day=${localDate}: ${error.message}`);
      },
      () => undefined, // best-effort: the read path wins next time
    );

  return {
    ...target,
    salesGoal: effectiveGoal,
    closeRatio,
    contactRatio,
    saleValueCents,
    qualified,
    frozen: false,
    goalBasis,
  };
}
