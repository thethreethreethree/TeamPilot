import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * The door screen's day (review 2026-12-20): an unknown zone name threw outside the route's try and answered 500, and a
 * phone that sent no zone was put on the UTC day. Now an unknown zone is a 400, and a missing one uses the company's.
 */
const st = vi.hoisted(() => ({ companyTz: "Pacific/Kiritimati" as string | null, frozenFor: [] as string[] }));

vi.mock("@/lib/api/callerScopedDb", () => ({ callerScopedDb: () => null }));
vi.mock("@/lib/coach/doorlog/dayTargetData", () => ({
  getOrFreezeDayTarget: vi.fn(async (a: { localDate: string }) => (st.frozenFor.push(a.localDate), { salesGoal: 1 })),
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: "rep1" } } }) },
    from: (t: string) => {
      const q: Record<string, unknown> = {};
      for (const m of ["select", "eq", "neq"]) q[m] = () => q;
      q.maybeSingle = async () =>
        t === "profiles"
          ? { data: { company_id: "co1", full_name: "R" }, error: null }
          : { data: st.companyTz ? { timezone: st.companyTz } : null, error: null };
      q.then = (r: (v: unknown) => unknown) => r({ count: 0, error: null });
      return q;
    },
  }),
}));

import { GET } from "../route";
import { computeLocalSalesDate } from "@/lib/coach/doorlog/salesDay";

const req = (qs: string) => ({ url: `http://x/api/coach/doorlog/day-target${qs}` }) as never;

beforeEach(() => {
  st.companyTz = "Pacific/Kiritimati";
  st.frozenFor = [];
});

describe("GET /api/coach/doorlog/day-target — the day", () => {
  it("an unknown zone name is a 400, not a 500", async () => {
    const res = await GET(req("?tz=Not/AZone"));
    expect(res.status).toBe(400);
    expect(st.frozenFor).toEqual([]);
  });
  it("no zone from the phone uses the company's zone", async () => {
    const res = await GET(req(""));
    expect(res.status).toBe(200);
    expect(st.frozenFor).toEqual([computeLocalSalesDate(new Date(), "Pacific/Kiritimati")]);
  });
  it("the phone's zone wins over the company's", async () => {
    await GET(req("?tz=America/Los_Angeles"));
    expect(st.frozenFor).toEqual([computeLocalSalesDate(new Date(), "America/Los_Angeles")]);
  });
});
