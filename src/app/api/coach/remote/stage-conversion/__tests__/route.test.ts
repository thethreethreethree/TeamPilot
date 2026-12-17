import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * POST /api/coach/remote/stage-conversion { ids }: stage events read through the caller's client, 150 deals a request
 * (a long id list never makes one oversized URL), ids once each; ordered by the company's stage list when it has one;
 * a failed read of either is a 500, never counts from part of the deals.
 */
const st = vi.hoisted(() => ({ inSizes: [] as number[], seen: [] as string[], eventsFailAt: -1, listErr: false, list: null as unknown }));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => ({ userId: "u1", companyId: "co1" })) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn(async () => ({})) }));
vi.mock("@/lib/api/callerScopedDb", () => ({
  callerScopedDb: () => ({
    from: (t: string) => {
      if (t === "deal_stage_list_current") return { select: () => ({ maybeSingle: async () => (st.listErr ? { data: null, error: { message: "x" } } : { data: st.list, error: null }) }) };
      let ids: string[] = [];
      const q = {
        select: () => q,
        eq: () => q,
        in: (_c: string, v: string[]) => ((ids = v), st.inSizes.push(v.length), st.seen.push(...v), q),
        order: () => q,
        range: async () => {
          if (st.inSizes.length - 1 === st.eventsFailAt) return { data: null, error: { message: "boom" } };
          return { data: ids.slice(0, 1).map((p, i) => ({ id: i, prospect_id: p, value: { status: "open", label: "Demo" }, created_at: "2026-12-01T00:00:00Z" })), error: null };
        },
      };
      return q;
    },
  }),
}));
import { NextRequest } from "next/server";
import { POST } from "../route";
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const send = (ids: string[]) => POST(new NextRequest("http://x/api/coach/remote/stage-conversion", { method: "POST", body: JSON.stringify({ ids }), headers: { "Content-Type": "application/json" } }));

beforeEach(() => {
  Object.assign(st, { inSizes: [], seen: [], eventsFailAt: -1, listErr: false, list: null });
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("stage conversion", () => {
  it("reads 400 deals 150 at a time, each once, and counts them", async () => {
    const ids = Array.from({ length: 400 }, (_, i) => id(i));
    const r = await send([...ids, ids[0]!]);
    expect(r.status).toBe(200);
    expect(st.inSizes).toEqual([150, 150, 100]);
    expect(new Set(st.seen).size).toBe(400);
    const j = await r.json();
    expect(j.ordered).toBe("first_seen");
    expect(j.rows[0]).toMatchObject({ stage: "Demo", reached: 3 });
  });
  it("orders by the company's stage list when it has one", async () => {
    st.list = { stages: [{ name: "Qualify" }, { name: "Demo" }, { name: "Won", kind: "won" }] };
    const j = await (await send([id(1)])).json();
    expect(j.ordered).toBe("list");
    // Qualify is on the list but no deal reached it, so it has no row; a won stage is never an open stage's row.
    expect(j.rows.map((r: { stage: string }) => r.stage)).toEqual(["Demo"]);
  });
  it("a failed read of any batch, or of the stage list, is a 500 — never counts from part of the deals", async () => {
    st.eventsFailAt = 1;
    expect((await send(Array.from({ length: 200 }, (_, i) => id(i)))).status).toBe(500);
    st.eventsFailAt = -1;
    st.listErr = true;
    expect((await send([id(1)])).status).toBe(500);
  });
  it("more than 3000 ids or a non-uuid is refused before any read", async () => {
    expect((await send(Array.from({ length: 3001 }, (_, i) => id(i)))).status).toBe(400);
    expect((await send(["nope"])).status).toBe(400);
    expect(st.inSizes).toEqual([]);
  });
});
