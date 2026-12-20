import { describe, it, expect, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { readTopicGroups } from "../marketRead";

/**
 * readTopicGroups (0319): every group minus the retired ones, read whole (2026-12-20). It was capped at the newest 500
 * groups, retired ones included, and 1000 retirements, so live groups past the cut were lost.
 */
function fakeDb(groups: Array<Record<string, unknown>>, retired: string[], fail?: { table: string; code?: string; message: string }) {
  return {
    from: (table: string) => {
      const b: Record<string, unknown> = {};
      for (const m of ["select", "eq", "order"]) b[m] = () => b;
      b.range = async (f: number, t: number) => {
        if (fail && fail.table === table) return { data: null, error: { code: fail.code, message: fail.message } };
        const rows = table === "market_topic_groups" ? groups : retired.map((group_id) => ({ group_id }));
        return { data: rows.slice(f, t + 1), error: null };
      };
      return b;
    },
  } as never;
}

describe("readTopicGroups", () => {
  it("reads every page: a live group past the first 1000 rows is kept and a retired one is left out", async () => {
    const groups = Array.from({ length: 1500 }, (_, i) => ({ id: `g${i}`, name: `G${i}`, members: ["a"], source: "manager", created_at: "2026-12-01T00:00:00Z" }));
    const retired = Array.from({ length: 1200 }, (_, i) => `g${i}`);
    const r = await readTopicGroups(fakeDb(groups, retired), "co1");
    expect(r.ok && r.groups.map((g) => g.id)).toEqual(Array.from({ length: 300 }, (_, i) => `g${1200 + i}`));
  });
  it("a missing table is no groups; any other failure is an error", async () => {
    expect(await readTopicGroups(fakeDb([], [], { table: "market_topic_groups", code: "42P01", message: 'relation "market_topic_groups" does not exist' }), "co1")).toEqual({ ok: true, groups: [] });
    expect((await readTopicGroups(fakeDb([], [], { table: "market_topic_group_retirements", message: "boom" }), "co1")).ok).toBe(false);
  });
});
