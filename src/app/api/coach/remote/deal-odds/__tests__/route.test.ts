import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * GET /api/coach/remote/deal-odds (0480; C-ENG-28). Pinned: closed deals and their last nightly level are read through the
 * caller's client (the RLS decides whose history); the record is read in chunks of 150; a failed read is a 500, never
 * an empty history.
 */
const st = vi.hoisted(() => ({
  deals: [] as Array<{ id: string; status: string }>,
  dealsErr: null as unknown,
  last: [] as Array<{ prospect_id: string; level: string }>,
  lastErr: null as unknown,
  chunks: [] as number[],
  statusFilter: [] as unknown[],
}));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => ({ userId: "u1", companyId: "co1" })) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/api/callerScopedDb", () => ({
  callerScopedDb: () => ({
    from: (table: string) => {
      const q: Record<string, unknown> = {};
      let ids: string[] = [];
      q.select = () => q;
      q.order = () => q;
      q.in = (col: string, v: unknown[]) => (col === "status" ? st.statusFilter.push(v) : ((ids = v as string[]), st.chunks.push(ids.length)), q);
      q.range = async (f: number, t: number) => ({ data: st.dealsErr ? null : st.deals.slice(f, t + 1), error: st.dealsErr });
      q.then = (r: (v: unknown) => unknown) => r(table === "deal_last_warning" ? { data: st.lastErr ? null : st.last.filter((l) => ids.includes(l.prospect_id)), error: st.lastErr } : { data: [], error: null });
      return q;
    },
  }),
}));
import { NextRequest } from "next/server";
import { GET } from "../route";
const get = () => GET(new NextRequest("http://x/api"));

beforeEach(() => {
  st.deals = [];
  st.dealsErr = null;
  st.last = [];
  st.lastErr = null;
  st.chunks = [];
  st.statusFilter = [];
});

describe("deal odds", () => {
  it("counts the caller's closed deals by their last nightly level, reading the record 150 deals at a time", async () => {
    st.deals = Array.from({ length: 160 }, (_, i) => ({ id: `d${i}`, status: i % 2 ? "won" : "lost" }));
    st.last = st.deals.map((d, i) => ({ prospect_id: d.id, level: i < 100 ? "ok" : "watch" }));
    const r = await get();
    expect(r.status).toBe(200);
    const j = await r.json();
    expect(j.table).toEqual({ closed: 160, byLevel: { at_risk: { won: 0, lost: 0 }, watch: { won: 30, lost: 30 }, ok: { won: 50, lost: 50 } } });
    expect(j).toMatchObject({ minClosed: 10, minAtLevel: 5 });
    expect(st.statusFilter).toEqual([["won", "lost"]]);
    expect(st.chunks).toEqual([150, 10]);
  });
  it("no closed deals: an empty history, no record read", async () => {
    const j = await (await get()).json();
    expect(j.table.closed).toBe(0);
    expect(st.chunks).toEqual([]);
  });
  it("a failed read is a 500, never an empty history", async () => {
    st.dealsErr = { message: "boom" };
    expect((await get()).status).toBe(500);
    st.dealsErr = null;
    st.deals = [{ id: "d1", status: "won" }];
    st.lastErr = { message: "boom" };
    expect((await get()).status).toBe(500);
  });
});
