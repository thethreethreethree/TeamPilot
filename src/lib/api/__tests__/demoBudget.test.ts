import { describe, it, expect, vi, beforeEach } from "vitest";

const calls: Array<[string, ...unknown[]]> = [];
let result: { count: number | null; error: { message: string } | null } = { count: 0, error: null };
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => {
    const q: Record<string, unknown> = {};
    for (const m of ["from", "select", "is", "eq", "gte"]) {
      q[m] = (...a: unknown[]) => (calls.push([m, ...a]), q);
    }
    q.then = (res: (v: unknown) => unknown) => res(result);
    return q;
  },
}));

import { DEMO_DAILY_REPLIES, demoBudgetExhausted } from "../demoBudget";

describe("public demo daily ceiling (2026-12-14)", () => {
  beforeEach(() => {
    calls.length = 0;
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("open below the ceiling, counting only this demo's own rows in the last day", async () => {
    result = { count: DEMO_DAILY_REPLIES - 1, error: null };
    expect(await demoBudgetExhausted("care_demo_ask", Date.parse("2026-12-14T12:00:00Z"))).toBe(false);
    expect(calls).toContainEqual(["from", "ai_usage"]);
    expect(calls).toContainEqual(["is", "company_id", null]);
    expect(calls).toContainEqual(["eq", "engine", "care_demo_ask"]);
    expect(calls).toContainEqual(["gte", "created_at", "2026-12-13T12:00:00.000Z"]);
  });

  it("closed at the ceiling", async () => {
    result = { count: DEMO_DAILY_REPLIES, error: null };
    expect(await demoBudgetExhausted("sales_demo_roleplay")).toBe(true);
  });

  it("a failed count leaves the demo to the per-IP limits", async () => {
    result = { count: null, error: { message: "down" } };
    expect(await demoBudgetExhausted("care_demo_ask")).toBe(false);
  });
});
