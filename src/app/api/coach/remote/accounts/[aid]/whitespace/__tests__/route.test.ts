import { describe, it, expect, vi, beforeEach } from "vitest";

/** GET /api/coach/remote/accounts/:aid/whitespace (C-ACCT-22): through the caller's client; unseen account 404; failed read 500. */
const AID = "55555555-5555-4555-8555-555555555555";
const st = vi.hoisted(() => ({ account: { id: "x" } as unknown, accErr: null as unknown, deals: [] as unknown[] | null, asked: [] as unknown[] }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => ({ userId: "u1", companyId: "co1" })) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/api/callerScopedDb", () => ({
  callerScopedDb: () => ({
    from: () => {
      const q: Record<string, unknown> = {};
      q.select = () => q;
      q.eq = () => q;
      q.maybeSingle = async () => ({ data: st.account, error: st.accErr });
      return q;
    },
  }),
}));
vi.mock("@/lib/coach/remote/prospects", () => ({ listProspects: vi.fn(async (_db: unknown, _r: unknown, o: unknown) => (st.asked.push(o), st.deals)) }));
import { NextRequest } from "next/server";
import { GET } from "../route";
const get = (aid = AID) => GET(new NextRequest("http://x/api"), { params: Promise.resolve({ aid }) });

beforeEach(() => {
  st.account = { id: AID };
  st.accErr = null;
  st.asked = [];
  st.deals = [
    { accountId: AID, status: "won", productLine: "Fiber" },
    { accountId: "other", status: "won", productLine: "TV" },
    { accountId: AID, status: "open", productLine: null },
  ];
});

describe("account whitespace", () => {
  it("this account's deals against the product lines on every deal the caller can see", async () => {
    const j = await (await get()).json();
    expect(j).toEqual({ bought: ["Fiber"], open: [], tried: [], untried: ["TV"], unlabelled: 1, catalog: 2 });
    expect(st.asked).toEqual([{ companyId: "co1", lite: true }]);
  });
  it("an account the caller can't see is a 404 and no deals are read; a bad id is a 404", async () => {
    st.account = null;
    expect((await get()).status).toBe(404);
    expect((await get("nope")).status).toBe(404);
    expect(st.asked).toEqual([]);
  });
  it("failed reads are 500s, never an empty catalog", async () => {
    st.accErr = { message: "boom" };
    expect((await get()).status).toBe(500);
    st.accErr = null;
    st.deals = null;
    expect((await get()).status).toBe(500);
  });
});
