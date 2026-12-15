import { describe, it, expect } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { nonSalesSubjects, subjectsNotIn, NON_SALES_KINDS } from "../nonSalesSubjects";
import { isSalesCall } from "../salesOnly";

/**
 * A fake admin client over two tables: meeting/huddle sessions and review events. Records every filter, answers each
 * `.range(from, to)` with that slice, and can fail one table's read.
 */
function fakeAdmin(
  sessions: { id: string }[],
  reviews: { subject: string }[] = [],
  fail: "coaching_sessions" | "events" | null = null,
) {
  const calls: { table: string; method: string; args: unknown[] }[] = [];
  const admin = {
    from(table: string) {
      const chain: Record<string, unknown> = {};
      let inSubjects: string[] | null = null;
      for (const m of ["select", "in", "eq", "order"]) {
        chain[m] = (...args: unknown[]) => {
          calls.push({ table, method: m, args });
          if (m === "in" && args[0] === "subject") inSubjects = args[1] as string[];
          return chain;
        };
      }
      chain.range = async (from: number, to: number) => {
        calls.push({ table, method: "range", args: [from, to] });
        if (fail === table) return { data: null, error: { message: "boom" } };
        const rows = table === "events" ? reviews.filter((r) => inSubjects?.includes(r.subject)) : sessions;
        return { data: rows.slice(from, to + 1), error: null };
      };
      return chain;
    },
  };
  return { admin: admin as unknown as SupabaseClient, calls };
}

const ids = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `m${i}` }));

describe("nonSalesSubjects", () => {
  it("asks for exactly the kinds isSalesCall treats as not a sales call", async () => {
    for (const k of NON_SALES_KINDS) expect(isSalesCall(k)).toBe(false);
    expect(isSalesCall("sales")).toBe(true);
    const { admin, calls } = fakeAdmin([]);
    await nonSalesSubjects(admin, { companyId: "co1" });
    expect(calls).toContainEqual({ table: "coaching_sessions", method: "in", args: ["session_kind", ["meeting", "huddle"]] });
  });

  it("scopes to the company or to the rep", async () => {
    const a = fakeAdmin([]);
    await nonSalesSubjects(a.admin, { companyId: "co1" });
    expect(a.calls).toContainEqual({ table: "coaching_sessions", method: "eq", args: ["company_id", "co1"] });
    const b = fakeAdmin([]);
    await nonSalesSubjects(b.admin, { agentId: "rep1" });
    expect(b.calls).toContainEqual({ table: "coaching_sessions", method: "eq", args: ["agent_id", "rep1"] });
  });

  it("returns only the meetings that carry a sales review, once each", async () => {
    const { admin } = fakeAdmin(
      [{ id: "m1" }, { id: "h1" }, { id: "m2" }],
      [{ subject: "sales_session:m1" }, { subject: "sales_session:m1" }, { subject: "sales_session:other" }],
    );
    expect(await nonSalesSubjects(admin, { agentId: "rep1" })).toEqual(["sales_session:m1"]);
  });

  it("with no meetings it reads no events at all", async () => {
    const { admin, calls } = fakeAdmin([]);
    expect(await nonSalesSubjects(admin, { agentId: "rep1" })).toEqual([]);
    expect(calls.some((c) => c.table === "events")).toBe(false);
  });

  it("2,500 meetings: every page is read and no events request carries more than 100 subjects (audit 2026-12-15)", async () => {
    const many = ids(2500);
    const { admin, calls } = fakeAdmin(many, [{ subject: "sales_session:m2400" }]);
    expect(await nonSalesSubjects(admin, { companyId: "co1" })).toEqual(["sales_session:m2400"]);
    const pages = calls.filter((c) => c.table === "coaching_sessions" && c.method === "range");
    expect(pages.map((c) => c.args[0])).toEqual([0, 1000, 2000]);
    const lists = calls.filter((c) => c.table === "events" && c.method === "in" && c.args[0] === "subject").map((c) => (c.args[1] as string[]).length);
    expect(lists.length).toBe(25);
    expect(Math.max(...lists)).toBeLessThanOrEqual(100);
  });

  it("looks for both sales reviews: the dissect and the growth review (review 2026-12-15)", async () => {
    const { admin, calls } = fakeAdmin([{ id: "m1" }]);
    await nonSalesSubjects(admin, { agentId: "rep1" });
    expect(calls).toContainEqual({ table: "events", method: "in", args: ["kind", ["coach.dissect_generated", "coach.sales_review_generated"]] });
  });

  it("a failed read of either table is null, never an empty list that would count everything", async () => {
    expect(await nonSalesSubjects(fakeAdmin([], [], "coaching_sessions").admin, { agentId: "rep1" })).toBeNull();
    expect(await nonSalesSubjects(fakeAdmin([{ id: "m1" }], [], "events").admin, { agentId: "rep1" })).toBeNull();
  });
});

describe("subjectsNotIn", () => {
  it("quotes each subject for PostgREST", () => {
    expect(subjectsNotIn(["sales_session:m1", "sales_session:h1"])).toBe('("sales_session:m1","sales_session:h1")');
  });

  it("is never empty, so the filter is the same with or without meetings", () => {
    expect(subjectsNotIn([])).toBe('("sales_session:none")');
  });
});
