import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * GET /api/coach/remote/pulse/accounts — Pulse part 3. Pinned: signed-out is 401 and reads nothing; briefs come through
 * the CALLER's client; each account's newest brief only; the shared verdict (briefAccess) decides visibility — a refused
 * brief is left out, a failed check is a 500; a failed read is a 500, never an empty week; a missing table is empty.
 */
type Res = { data: unknown; error: { message: string; code?: string } | null };
const st = vi.hoisted(() => ({
  ctx: { userId: "m-1", companyId: "co1" } as null | { userId: string; companyId: string },
  tables: {} as Record<string, Res>,
  asked: [] as string[],
  verdicts: null as boolean[] | null,
  verdictThrows: false,
  bases: [] as string[][],
}));

function chain(table: string) {
  st.asked.push(table);
  const res = st.tables[table] ?? { data: [], error: null };
  const q: Record<string, unknown> = {};
  for (const m of ["select", "gte", "order", "limit", "in", "eq"]) q[m] = () => q;
  q.then = (ok: (r: Res) => unknown) => Promise.resolve(res).then(ok);
  q.range = (from: number) => (from === 0 ? q : { then: (ok: (r: Res) => unknown) => Promise.resolve({ data: [], error: null } as Res).then(ok) });
  return q;
}

vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => st.ctx) }));
vi.mock("@/lib/api/callerScopedDb", () => ({ callerScopedDb: () => ({ from: chain }) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ from: () => { throw new Error("admin reads go through briefVerdicts only"); } }) }));
vi.mock("@/lib/coach/remote/revenue/briefAccess", () => ({
  briefVerdicts: vi.fn(async (_db: unknown, _admin: unknown, _u: string, bases: string[][]) => {
    st.bases = bases;
    if (st.verdictThrows) throw new Error("hidden check failed");
    return st.verdicts ?? bases.map(() => true);
  }),
}));

import { GET } from "../route";
const get = async () => {
  const r = await GET(new Request("http://x/api/coach/remote/pulse/accounts") as never);
  return { status: r.status, body: await r.json() };
};
const brief = { standing: "Keen.", risks: [{ text: "Budget" }], next: [{ text: "Send quote" }] };

beforeEach(() => {
  st.ctx = { userId: "m-1", companyId: "co1" };
  st.asked = [];
  st.verdicts = null;
  st.verdictThrows = false;
  st.bases = [];
  st.tables = {
    account_briefs: {
      data: [
        { id: 9, account_id: "a1", basis: "s2:1,s3:1", brief, created_at: "2026-12-06T10:00:00Z" },
        { id: 4, account_id: "a1", basis: "s1:1", brief, created_at: "2026-12-03T10:00:00Z" },
        { id: 7, account_id: "a2", basis: "s4:1", brief, created_at: "2026-12-05T10:00:00Z" },
      ],
      error: null,
    },
    accounts_current: { data: [{ id: "a1", name: "Acme" }, { id: "a2", name: "Globex" }], error: null },
  };
});

describe("pulse accounts route", () => {
  it("signed out is 401 and reads nothing", async () => {
    st.ctx = null;
    expect((await get()).status).toBe(401);
    expect(st.asked).toEqual([]);
  });
  it("each account's newest brief, judged by the shared verdict, with its name", async () => {
    const { status, body } = await get();
    expect(status).toBe(200);
    expect(st.bases).toEqual([["s2", "s3"], ["s4"]]);
    expect(body.accounts.map((a: { accountId: string; name: string }) => [a.accountId, a.name])).toEqual([["a1", "Acme"], ["a2", "Globex"]]);
  });
  it("a brief the verdict refuses is left out — not replaced by an older one", async () => {
    st.verdicts = [false, true];
    expect((await get()).body.accounts.map((a: { accountId: string }) => a.accountId)).toEqual(["a2"]);
  });
  it("a failed visibility check is a 500, never a feed", async () => {
    st.verdictThrows = true;
    expect((await get()).status).toBe(500);
  });
  it("a failed briefs or names read is a 500; a missing table is an empty week", async () => {
    st.tables.accounts_current = { data: null, error: { message: "boom" } };
    expect((await get()).status).toBe(500);
    st.tables.account_briefs = { data: null, error: { message: "boom" } };
    expect((await get()).status).toBe(500);
    st.tables.account_briefs = { data: null, error: { message: "missing", code: "42P01" } };
    expect(await get()).toEqual({ status: 200, body: { days: 7, accounts: [] } });
  });
});
