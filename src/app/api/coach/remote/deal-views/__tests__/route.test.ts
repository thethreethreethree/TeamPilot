import { describe, it, expect, vi, beforeEach } from "vitest";

/** /api/coach/remote/deal-views (0371): your own saved board views; a removal is a row, never a delete. */
const st = vi.hoisted(() => ({ rows: [] as unknown[], error: null as { message: string } | null, read: [] as unknown[], readError: null as { message: string } | null, selected: "", count: 0, countNeq: "" }));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => ({ userId: "u1", companyId: "co1" })) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/api/callerScopedDb", () => ({
  callerScopedDb: () => ({
    from: () => ({
      insert: async (row: unknown) => (st.rows.push(row), { error: st.error }),
      select: (cols: string) => {
        st.selected = cols;
        return {
          order: () => ({ limit: async () => ({ data: st.readError ? null : st.read, error: st.readError }) }),
          // The live-view count on save (review 2026-12-20), without the name being saved.
          neq: async (_c: string, v: string) => ((st.countNeq = v), { count: st.count, error: null }),
        };
      },
    }),
  }),
}));
import { NextRequest } from "next/server";
import { GET, POST } from "../route";
import { withStageNow } from "@/lib/coach/remote/revenue/dealBoard";
const post = (body: unknown) => POST(new NextRequest("http://x/api", { method: "POST", body: JSON.stringify(body) }));
beforeEach(() => {
  st.rows = [];
  st.error = null;
  st.read = [];
  st.readError = null;
  st.selected = "";
  st.count = 0;
  st.countNeq = "";
});

describe("saved deal views", () => {
  it("saves your filters under a name", async () => {
    expect((await post({ name: "At risk this month", filters: { risk: "at_risk", close: "this_month" } })).status).toBe(200);
    expect(st.rows).toEqual([{ company_id: "co1", user_id: "u1", name: "At risk this month", filters: { risk: "at_risk", close: "this_month" }, removed: false }]);
  });
  it("an amount range is kept with the view; a negative or text amount is refused", async () => {
    expect((await post({ name: "Big ones", filters: { minAmount: 10000, maxAmount: 50000 } })).status).toBe(200);
    expect(st.rows.at(-1)).toMatchObject({ filters: { minAmount: 10000, maxAmount: 50000 } });
    expect((await post({ name: "X", filters: { minAmount: -1 } })).status).toBe(400);
    expect((await post({ name: "X", filters: { maxAmount: "lots" } })).status).toBe(400);
  });
  it("R15b: a view keeps the columns it hides; an unknown column is refused", async () => {
    expect((await post({ name: "Lean", filters: { hide: ["contacts", "todo"] } })).status).toBe(200);
    expect(st.rows.at(-1)).toMatchObject({ filters: { hide: ["contacts", "todo"] } });
    expect((await post({ name: "X", filters: { hide: ["deal"] } })).status).toBe(400);
    expect((await post({ name: "X", filters: { hide: "todo" } })).status).toBe(400);
    // C-DEAL-03: a view keeps its sort; an unknown one is refused.
    expect((await post({ name: "Big first", filters: { sort: "amount" } })).status).toBe(200);
    expect(st.rows.at(-1)).toMatchObject({ filters: { sort: "amount" } });
    expect((await post({ name: "X", filters: { sort: "random" } })).status).toBe(400);
  });
  it("0476: a view keeps a deal type or none set; any other type is refused", async () => {
    expect((await post({ name: "Upsells", filters: { dealType: "upsell" } })).status).toBe(200);
    expect((await post({ name: "Untyped", filters: { dealType: "(none)" } })).status).toBe(200);
    expect((await post({ name: "X", filters: { dealType: "partner" } })).status).toBe(400);
  });
  it("removing is a new row", async () => {
    await post({ name: "Old", removed: true });
    expect(st.rows).toEqual([{ company_id: "co1", user_id: "u1", name: "Old", filters: {}, removed: true }]);
  });
  it("an unknown filter is refused before the database", async () => {
    expect((await post({ name: "X", filters: { owner: "someone" } })).status).toBe(400);
    expect(st.rows).toEqual([]);
  });
  it("a failed save is a 500", async () => {
    st.error = { message: "boom" };
    expect((await post({ name: "X", filters: {} })).status).toBe(500);
  });
  it("the search text isn't kept with a view (0388: a search is usually a name, and would outlive erasure)", async () => {
    await post({ name: "Acme ones", filters: { q: "Betty Smith", risk: "flagged" } });
    expect(st.rows).toEqual([{ company_id: "co1", user_id: "u1", name: "Acme ones", filters: { risk: "flagged" }, removed: false }]);
  });
});

describe("0452: a saved view's stage follows a rename", () => {
  const get = () => GET(new NextRequest("http://x/api"));
  it("a view saved on a stage since renamed opens on the stage's name today", async () => {
    st.read = [{ name: "Late", filters: { stage: "Proposal", risk: "flagged" }, stage_now: "Offer" }];
    const r = await get();
    expect(r.status).toBe(200);
    expect(st.selected).toContain("stage_now");
    expect((await r.json()).views).toEqual([{ name: "Late", filters: { stage: "Offer", risk: "flagged" } }]);
  });
  it("a view without a stage, or whose stage reads back as written, is unchanged", async () => {
    st.read = [
      { name: "Any", filters: { risk: "flagged" }, stage_now: null },
      { name: "None", filters: { stage: "(none)" }, stage_now: "(none)" },
    ];
    expect((await (await get()).json()).views).toEqual([
      { name: "Any", filters: { risk: "flagged" } },
      { name: "None", filters: { stage: "(none)" } },
    ]);
  });
  it("a failed read is a 500, never an empty list", async () => {
    st.readError = { message: "boom" };
    expect((await get()).status).toBe(500);
  });
  it("withStageNow never adds a stage a view didn't have", () => {
    expect(withStageNow({ risk: "ok" }, "Offer")).toEqual({ risk: "ok" });
    expect(withStageNow({ stage: "Proposal" }, null)).toEqual({ stage: "Proposal" });
  });
});

describe("saved views with an AI field (0470)", () => {
  it("a field and a key are saved; a key with a customer's words is refused", async () => {
    expect((await post({ name: "No budget", filters: { status: "open", aiField: { id: "budget", value: "no" } } })).status).toBe(200);
    expect((await post({ name: "Big", filters: { aiField: { id: "size", value: "c:large" } } })).status).toBe(200);
    expect((await post({ name: "Words", filters: { aiField: { id: "pain", value: "Orders get lost" } } })).status).toBe(400);
    expect((await post({ name: "Bad id", filters: { aiField: { id: "Bad Id", value: "(set)" } } })).status).toBe(400);
  });
  it("a 51st view is refused plainly; replacing one of your 50 by name still saves (review 2026-12-20)", async () => {
    st.count = 50;
    const r = await post({ name: "One more", filters: {} });
    expect(r.status).toBe(409);
    expect((await r.json()).error).toMatch(/50 saved views/);
    expect(st.countNeq).toBe("One more");
    expect(st.rows).toEqual([]);
    st.count = 49;
    expect((await post({ name: "Existing", filters: {} })).status).toBe(200);
    expect((await post({ name: "Gone", removed: true })).status).toBe(200);
  });
});
