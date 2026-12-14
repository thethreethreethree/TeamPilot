import { describe, it, expect } from "vitest";
import { assignmentForRep } from "../training";

/**
 * A failed read is not "that practice isn't assigned to you" (review 2026-12-14). The roleplay review answered 404
 * after the rep had done the whole practice; now the read failure throws and the route answers 500.
 */
function admin(fail: "" | "training_assignments" | "training_scenarios", rows: Record<string, unknown>) {
  return {
    from: (table: string) => {
      const c: Record<string, unknown> = {};
      for (const m of ["select", "eq"]) c[m] = () => c;
      c.maybeSingle = async () => (table === fail ? { data: null, error: { message: "db down" } } : { data: rows[table] ?? null, error: null });
      return c;
    },
  } as never;
}
const rows = { training_assignments: { id: "a1", assigned_by: "m1", scenario_id: "sc1" }, training_scenarios: { id: "sc1", title: "T", focus: "Discovery" } };

describe("assignmentForRep", () => {
  it("returns the rep's assignment and scenario", async () => {
    const r = await assignmentForRep(admin("", rows), "co1", "rep1", "a1");
    expect(r).toMatchObject({ id: "a1", assignedBy: "m1", scenario: { focus: "Discovery" } });
  });
  it("no row is still null (not theirs)", async () => {
    expect(await assignmentForRep(admin("", {}), "co1", "rep1", "a1")).toBeNull();
  });
  it.each(["training_assignments", "training_scenarios"] as const)("a failed %s read throws", async (t) => {
    await expect(assignmentForRep(admin(t, rows), "co1", "rep1", "a1")).rejects.toThrow(/read failed/);
  });
});
