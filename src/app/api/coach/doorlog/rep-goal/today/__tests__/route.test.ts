import { describe, it, expect, vi, beforeEach } from "vitest";

const st = vi.hoisted(() => ({
  user: { id: "rep1" } as { id: string } | null,
  company: "co1" as string | null,
  inserted: [] as unknown[],
  insertError: null as { message: string } | null,
  count: 0,
}));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));

vi.mock("@/lib/api/callerScopedDb", () => ({ callerScopedDb: () => null }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: st.user } }) },
    from: (t: string) => {
      if (t === "profiles") {
        const b: Record<string, unknown> = {};
        b.select = () => b;
        b.eq = () => b;
        b.maybeSingle = async () => ({ data: st.company ? { company_id: st.company } : null, error: null });
        return b;
      }
      const c: Record<string, unknown> = {};
      c.eq = () => c;
      c.then = (r: (v: unknown) => unknown) => r({ count: st.count, error: null });
      return {
        select: () => c,
        insert: async (row: unknown) => {
          st.inserted.push(row);
          return { error: st.insertError };
        },
      };
    },
  }),
}));

import { POST } from "../route";

const req = (body: unknown) =>
  new Request("http://x/api/coach/doorlog/rep-goal/today", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  }) as never;

beforeEach(() => {
  st.user = { id: "rep1" };
  st.company = "co1";
  st.inserted = [];
  st.insertError = null;
  st.count = 0;
});

describe("POST /api/coach/doorlog/rep-goal/today", () => {
  it("records the rep's goal for their own local day, as themselves", async () => {
    const res = await POST(req({ salesGoal: 3, tz: "America/Los_Angeles" }));
    expect(res.status).toBe(200);
    const j = await res.json();
    expect(j).toMatchObject({ ok: true, salesGoal: 3 });
    expect(j.localDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(st.inserted).toEqual([{ rep_id: "rep1", company_id: "co1", local_date: j.localDate, sales_goal: 3 }]);
  });

  it("refuses a goal outside 1..100 or not a whole number, and writes nothing", async () => {
    for (const g of [0, -1, 101, 2.5, "3"]) expect((await POST(req({ salesGoal: g }))).status).toBe(400);
    expect(st.inserted).toEqual([]);
  });

  it("signed out is 401; an unknown time zone is 400", async () => {
    st.user = null;
    expect((await POST(req({ salesGoal: 2 }))).status).toBe(401);
    st.user = { id: "rep1" };
    expect((await POST(req({ salesGoal: 2, tz: "Not/AZone" }))).status).toBe(400);
    expect(st.inserted).toEqual([]);
  });

  it("a refused or failed insert is an error, never a silent ok", async () => {
    st.insertError = { message: "new row violates row-level security policy" };
    expect((await POST(req({ salesGoal: 2 }))).status).toBe(500);
    st.insertError = { message: 'relation "rep_day_goal_choices" does not exist' };
    expect((await POST(req({ salesGoal: 2 }))).status).toBe(503);
  });

  it("refuses another choice once today holds the daily ceiling, and writes nothing", async () => {
    st.count = 50;
    const res = await POST(req({ salesGoal: 3, tz: "America/Los_Angeles" }));
    expect(res.status).toBe(429);
    expect(st.inserted).toEqual([]);
  });
});
