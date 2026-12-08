import { describe, it, expect, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { getOrFreezeDayTarget } from "../dayTargetData";
import { calculateDayTarget } from "../dayTarget";

/**
 * The rep's own goal for today (0455) is applied over the frozen day target, with the day's frozen ratios. Without
 * a choice the day is exactly what it was; a failed read of the choice is thrown, never silently skipped.
 */
type Res = { data: unknown; error: { message: string; code?: string } | null; count?: number };
function db(tables: Record<string, Res>) {
  return {
    from: (t: string) => {
      const res = tables[t] ?? { data: null, error: null, count: 0 };
      const b: Record<string, unknown> = {};
      for (const m of ["select", "eq", "neq", "gte", "lte", "order", "limit"]) b[m] = () => b;
      b.maybeSingle = async () => res;
      b.insert = () => ({ then: (ok: () => void) => ok() });
      b.then = (resolve: (v: Res) => void) => resolve(res);
      return b;
    },
  } as never;
}
const frozen: Res = {
  data: { doors_target: 80, presentations_target: 18, sold_target: 2, used_starter: false, sales_goal: 2, close_ratio: 0.111, contact_ratio: 0.227 },
  error: null,
};
const args = (d: never) => ({ db: d, repId: "rep1", companyId: "co1", localDate: "2026-12-08" });

describe("getOrFreezeDayTarget — the rep's goal for today", () => {
  it("no choice: the frozen day, unchanged", async () => {
    const v = await getOrFreezeDayTarget(args(db({ rep_day_target: frozen, rep_day_goal_choices: { data: null, error: null } })));
    expect(v).toMatchObject({ salesGoal: 2, soldTarget: 2, doorsTarget: 80, frozen: true });
    expect(v.goalBasis).not.toBe("rep");
  });

  it("a choice: the goal is the rep's and the targets follow it, from the day's frozen ratios", async () => {
    const v = await getOrFreezeDayTarget(args(db({ rep_day_target: frozen, rep_day_goal_choices: { data: { sales_goal: 4 }, error: null } })));
    const expected = calculateDayTarget({ salesGoal: 4, closeRatio: 0.111, contactRatio: 0.227, qualified: true });
    expect(v).toMatchObject({ salesGoal: 4, goalBasis: "rep", soldTarget: 4, doorsTarget: expected.doorsTarget, presentationsTarget: expected.presentationsTarget });
    expect(v.closeRatio).toBe(0.111);
  });

  it("before 0455 is applied the day works as before", async () => {
    const v = await getOrFreezeDayTarget(args(db({ rep_day_target: frozen, rep_day_goal_choices: { data: null, error: { message: 'relation "rep_day_goal_choices" does not exist', code: "42P01" } } })));
    expect(v.salesGoal).toBe(2);
  });

  it("any other failure reading the choice is thrown, so a rep is never shown the wrong goal", async () => {
    await expect(
      getOrFreezeDayTarget(args(db({ rep_day_target: frozen, rep_day_goal_choices: { data: null, error: { message: "timeout" } } }))),
    ).rejects.toMatchObject({ message: "timeout" });
  });

  it("an error that only NAMES the table (a permission failure) is thrown, not read as 'not migrated yet'", async () => {
    const denied = { message: "permission denied for table rep_day_goal_choices", code: "42501" };
    await expect(
      getOrFreezeDayTarget(args(db({ rep_day_target: frozen, rep_day_goal_choices: { data: null, error: denied } }))),
    ).rejects.toMatchObject({ code: "42501" });
  });

  it("PostgREST's missing-table answer also reads as 'not migrated yet'", async () => {
    const missing = { message: "Could not find the table 'public.rep_day_goal_choices' in the schema cache", code: "PGRST205" };
    const v = await getOrFreezeDayTarget(args(db({ rep_day_target: frozen, rep_day_goal_choices: { data: null, error: missing } })));
    expect(v.salesGoal).toBe(2);
  });
});
