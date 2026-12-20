import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * GET /api/coach/gamification/my-points — the caller's OWN banked-session points. 401 unauthenticated; otherwise
 * returns the rows (points + band from detail) + total/avg computed by the app. The supabase client is faked.
 */
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/supabase/auth-helpers", () => ({ getCurrentAuthContext: vi.fn() }));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));

import { createClient } from "@/lib/supabase/server";
import { getCurrentAuthContext } from "@/lib/supabase/auth-helpers";
import { GET } from "../route";

const setAuth = (v: unknown) => (getCurrentAuthContext as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(v);
const setRows = (rows: unknown[]) =>
  (createClient as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
    from: () => {
      const chain: Record<string, unknown> = {};
      chain.select = () => chain;
      chain.eq = () => chain;
      chain.in = () => chain; // the 0301 channel scope
      chain.order = () => chain;
      chain.limit = () => chain;
      chain.range = () => chain;
      chain.then = (resolve: (v: unknown) => unknown) => resolve({ data: rows, error: null });
      return chain;
    },
  });
const req = () => new Request("http://localhost/api/coach/gamification/my-points") as never;

beforeEach(() => vi.clearAllMocks());

describe("GET my-points", () => {
  it("401 when unauthenticated", async () => {
    setAuth(null);
    setRows([]);
    expect((await GET(req())).status).toBe(401);
  });

  it("returns the caller's points with total + avg + band from detail", async () => {
    setAuth({ userId: "u1", companyId: "c1", isAdmin: false });
    setRows([
      { session_id: "s1", points: 60, detail: { band: "solid" }, created_at: "2026-08-01T00:00:00Z" },
      { session_id: "s2", points: 80, detail: { band: "strong" }, created_at: "2026-08-02T00:00:00Z" },
    ]);
    const body = await (await GET(req())).json();
    expect(body.sessions).toBe(2);
    expect(body.total).toBe(140);
    expect(body.avg).toBe(70);
    expect(body.strong).toBe(1); // the 80-pt session is strong (>=80); the 60 is not
    expect(body.rows[0]).toMatchObject({ session_id: "s1", points: 60, band: "solid" });
  });

  it("empty history → zeros, not an error", async () => {
    setAuth({ userId: "u1", companyId: "c1", isAdmin: false });
    setRows([]);
    const body = await (await GET(req())).json();
    expect(body).toMatchObject({ sessions: 0, total: 0, avg: 0, rows: [] });
  });

  it("summary is over the FULL history; the trend rows are bounded to the recent window", async () => {
    // 205 sessions, 10 points each. The summary must reflect all 205 (matching the leaderboard's SUM); the trend
    // payload is capped at the most-recent 200 — the fix for the ascending+limit(200) truncation that used to
    // return the OLDEST 200 and a total over only those.
    setAuth({ userId: "u1", companyId: "c1", isAdmin: false });
    const many = Array.from({ length: 205 }, (_, i) => ({
      session_id: `s${i}`, points: 10, detail: { band: "solid" }, created_at: `2026-01-01T00:00:${String(i % 60).padStart(2, "0")}Z`,
    }));
    setRows(many);
    const body = await (await GET(req())).json();
    expect(body.sessions).toBe(205); // full count, not 200
    expect(body.total).toBe(2050); // SUM over all 205, not the first 200
    expect(body.rows).toHaveLength(200); // trend bounded to the recent window
    expect(body.rows[0].session_id).toBe("s5"); // the recent 200 = indices 5..204 (oldest 5 dropped)
  });
});

describe("GET my-points — the rep's own deal count", () => {
  it("returns deals = the caller's sold calls, because the leaderboard sends a rep no rows", async () => {
    setAuth({ userId: "u1", companyId: "c1", isAdmin: false });
    (createClient as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
      from: (table: string) => {
        const data =
          table === "coaching_sessions"
            ? [{ created_at: "2026-08-01T00:00:00Z" }, { created_at: "2026-08-05T00:00:00Z" }, { created_at: "2026-08-09T00:00:00Z" }]
            : [{ session_id: "s1", points: 70, detail: { band: "solid" }, created_at: "2026-08-01T00:00:00Z" }];
        const chain: Record<string, unknown> = {};
        for (const k of ["select", "eq", "in", "order", "limit", "range"]) chain[k] = () => chain;
        chain.then = (resolve: (v: unknown) => unknown) => resolve({ data, error: null });
        return chain;
      },
    });
    const body = await (await GET(req())).json();
    expect(body.deals).toBe(3);
  });

  it("a failed sold read is said in words, like a failed ledger read (2026-12-21)", async () => {
    setAuth({ userId: "u1", companyId: "c1", isAdmin: false });
    (createClient as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
      from: (table: string) => {
        const chain: Record<string, unknown> = {};
        for (const k of ["select", "eq", "in", "order", "limit", "range"]) chain[k] = () => chain;
        chain.then = (resolve: (v: unknown) => unknown) =>
          resolve(table === "coaching_sessions" ? { data: null, error: { message: "boom" } } : { data: [], error: null });
        return chain;
      },
    });
    const res = await GET(req());
    expect(res.status).toBe(500);
    expect((await res.json()).error).toBe("Couldn't load your points.");
  });

  it("counts every sale past the API's 1000-row page", async () => {
    setAuth({ userId: "u1", companyId: "c1", isAdmin: false });
    const sales = Array.from({ length: 1205 }, (_, i) => ({ created_at: new Date(Date.UTC(2025, 0, 1) + i * 3600_000).toISOString() }));
    (createClient as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
      from: (table: string) => {
        let lo = 0;
        let hi = 999; // the API's cap when no range is asked for
        const all = table === "coaching_sessions" ? sales : [{ session_id: "s1", points: 70, detail: { band: "solid" }, created_at: "2026-08-01T00:00:00Z" }];
        const chain: Record<string, unknown> = {};
        for (const k of ["select", "eq", "in", "order", "limit"]) chain[k] = () => chain;
        chain.range = (a: number, b: number) => {
          lo = a;
          hi = b;
          return chain;
        };
        chain.then = (resolve: (v: unknown) => unknown) => resolve({ data: all.slice(lo, hi + 1), error: null });
        return chain;
      },
    });
    const body = await (await GET(req())).json();
    expect(body.deals).toBe(1205);
  });
});
