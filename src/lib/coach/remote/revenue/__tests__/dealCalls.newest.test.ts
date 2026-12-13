import { describe, it, expect, vi } from "vitest";

/**
 * loadDealCalls reads the deal's NEWEST 200 call links (review 2026-12-14). Oldest-first with the cap read a deal past
 * 200 calls from calls 196-200 forever, and its brief never went stale.
 */
vi.mock("server-only", () => ({}));
const got = vi.hoisted(() => ({ orders: [] as Array<[string, string, unknown]> }));
import { loadDealCalls } from "../dealCalls";

const db = {
  from: (table: string) => {
    const q: Record<string, unknown> = {};
    for (const m of ["select", "eq", "limit", "in"]) q[m] = () => q;
    q.order = (col: string, opts?: unknown) => (got.orders.push([table, col, opts]), q);
    q.then = (r: (v: unknown) => unknown) => r({ data: [], error: null });
    return q;
  },
} as never;

describe("loadDealCalls newest links", () => {
  it("orders the call links newest first", async () => {
    await loadDealCalls(db, "d1");
    expect(got.orders).toContainEqual(["remote_prospect_calls", "id", { ascending: false }]);
  });
});
