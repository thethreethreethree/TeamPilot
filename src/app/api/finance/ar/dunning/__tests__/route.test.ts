import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * GET /api/finance/ar/dunning: a failed worklist read is a 500 (an empty list would claim nobody is late); a failed
 * ladder read is said as policiesFailed, never as an empty ladder ("You haven't set an escalation ladder").
 */
const st = vi.hoisted(() => ({ wlErr: false, polErr: false, user: true as boolean, wlRows: 1 }));
vi.mock("@/lib/supabase/config", () => ({ supabaseEnabled: true }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(async () => ({
    auth: { getUser: async () => ({ data: { user: st.user ? { id: "u1" } : null } }) },
    from: (t: string) => ({
      select: () => {
        const wl = (from: number) => {
          if (st.wlErr) return { data: null, error: { message: "x" } };
          // st.wlRows rows in total, served in the pages the route asks for.
          const all = Array.from({ length: st.wlRows }, (_, i) => ({ invoice_id: `i${i}`, stage_due: 1, stage_actioned: null }));
          return { data: all.slice(from, from + 1000), error: null };
        };
        const pol = async () => (st.polErr ? { data: null, error: { message: "y" } } : { data: [{ id: "p1", stage: 1, days_overdue: 7 }], error: null });
        return t === "fin_dunning_worklist"
          ? { order: () => ({ order: () => ({ range: async (from: number) => wl(from) }) }) }
          : { order: pol };
      },
    }),
  })),
}));
import { GET } from "../route";

beforeEach(() => {
  Object.assign(st, { wlErr: false, polErr: false, user: true, wlRows: 1 });
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("collections worklist", () => {
  it("returns the worklist and the ladder", async () => {
    const j = await (await GET()).json();
    expect(j.worklist).toHaveLength(1);
    expect(j.policies).toHaveLength(1);
    expect(j.policiesFailed).toBe(false);
  });
  it("an unread ladder is said, not shown as no ladder", async () => {
    st.polErr = true;
    const r = await GET();
    expect(r.status).toBe(200);
    const j = await r.json();
    expect(j.policiesFailed).toBe(true);
    expect(j.worklist).toHaveLength(1);
  });
  it("an unread worklist is a 500, never an empty list", async () => {
    st.wlErr = true;
    expect((await GET()).status).toBe(500);
  });
  it("a worklist past 1000 invoices comes back whole", async () => {
    st.wlRows = 1500;
    expect((await (await GET()).json()).worklist).toHaveLength(1500);
  });
  it("signed out is a 401", async () => {
    st.user = false;
    expect((await GET()).status).toBe(401);
  });
});
