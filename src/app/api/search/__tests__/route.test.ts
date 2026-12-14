import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/supabase/auth-helpers", () => ({ getCurrentAuthContext: vi.fn(async () => ({ userId: "u1", companyId: "co1" })) }));
vi.mock("@/lib/coach/remote/search", () => ({ runCallSearch: vi.fn() }));
// 0395: deals the caller only co-owns, through the pipeline's own check and a read pinned to the company and those ids.
const co = vi.hoisted(() => ({ ids: [] as string[] | null, rows: [] as unknown[], fail: false, calls: [] as Array<[string, unknown]> }));
vi.mock("@/lib/coach/remote/revenue/dealSplits", () => ({ coOwnedDealIds: vi.fn(async () => co.ids) }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (table: string) => {
      co.calls.push(["from", table]);
      const b: Record<string, unknown> = {};
      for (const m of ["select", "eq", "in", "or", "order", "limit"]) b[m] = (...a: unknown[]) => (co.calls.push([m, a]), b);
      b.then = (res: (v: unknown) => unknown) => res(co.fail ? { data: null, error: { message: "down" } } : { data: co.rows, error: null });
      return b;
    },
  }),
}));
// Per-table answers (revenue Phase 12c): accounts, deals and contacts by name, through the caller's client.
const tables = vi.hoisted(() => ({ rows: {} as Record<string, unknown[]>, failing: new Set<string>(), failingByIds: new Set<string>(), seen: [] as string[] }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(async () => ({
    from: (table: string) => {
      tables.seen.push(table);
      const b: Record<string, unknown> = {};
      let byIds = false;
      for (const m of ["select", "is", "or", "order", "limit", "ilike", "eq"]) b[m] = () => b;
      b.in = () => ((byIds = true), b);
      b.then = (res: (v: unknown) => unknown) => res(tables.failing.has(table) || (byIds && tables.failingByIds.has(table)) ? { data: null, error: { message: "down" } } : { data: tables.rows[table] ?? [], error: null });
      return b;
    },
  })),
}));

import { runCallSearch } from "@/lib/coach/remote/search";
import { GET } from "../route";

const req = (q: string) => ({ nextUrl: new URL(`http://x/api/search?q=${encodeURIComponent(q)}`) }) as never;

beforeEach(() => {
  vi.clearAllMocks();
  tables.rows = {};
  tables.failing = new Set();
  tables.failingByIds = new Set();
  tables.seen = [];
  co.ids = [];
  co.rows = [];
  co.fail = false;
  co.calls = [];
});

describe("GET /api/search — sales calls (RSS Phase 5, F12.4)", () => {
  it("includes calls matched on what was said, through runCallSearch, two hits each", async () => {
    vi.mocked(runCallSearch).mockResolvedValue({
      ok: true,
      truncated: false,
      rows: [{
        sessionId: "s1", repId: "r1", repName: "Rae", channel: "phone", callLabel: "Acme", startedAt: "2026-11-20T10:00:00Z", outcome: null, score: null,
        hits: [1, 2, 3].map((seq) => ({ seq, speaker: "customer", text: `price ${seq}`, atMs: seq * 1000 })),
      }],
    });
    const j = await (await GET(req("price"))).json();
    expect(runCallSearch).toHaveBeenCalledWith(expect.anything(), { q: "price" });
    expect(j.salesCalls).toEqual([{ sessionId: "s1", callLabel: "Acme", channel: "phone", startedAt: "2026-11-20T10:00:00Z", repName: "Rae", hits: [
      { seq: 1, speaker: "customer", text: "price 1", atMs: 1000 }, { seq: 2, speaker: "customer", text: "price 2", atMs: 2000 },
    ] }]);
    expect(j.salesCallsFailed).toBe(false);
  });
  it("a failed call search is flagged, never shown as 'no calls'", async () => {
    vi.mocked(runCallSearch).mockResolvedValue({ ok: false, status: 500, error: "The transcript search failed." });
    const j = await (await GET(req("price"))).json();
    expect(j.salesCalls).toEqual([]);
    expect(j.salesCallsFailed).toBe(true);
  });
  it("an empty query returns the empty shape, with no call search", async () => {
    const j = await (await GET(req("  "))).json();
    expect(j).toEqual({ files: [], chatMessages: [], supportMessages: [], salesCalls: [], accounts: [], deals: [], contacts: [] });
    expect(runCallSearch).not.toHaveBeenCalled();
  });
});

describe("GET /api/search — accounts, deals and contacts (revenue Phase 12c, F12.4)", () => {
  it("found by name through the caller's own client", async () => {
    vi.mocked(runCallSearch).mockResolvedValue({ ok: true, truncated: false, rows: [] });
    tables.rows = { accounts_current: [{ id: "a1", name: "Acme" }], remote_prospects_current: [{ id: "d1", name: "Acme rollout", organization: "Acme", status: "open" }], contacts_current: [{ id: "c1", name: "Sam", title: "CFO", account_id: "a1" }] };
    const j = await (await GET(req("acme"))).json();
    expect(j.accounts).toEqual([{ id: "a1", name: "Acme" }]);
    expect(j.deals[0].id).toBe("d1");
    expect(j.contacts[0].account_id).toBe("a1");
    expect(j.revenueFailed).toBe(false);
    expect(tables.seen).toEqual(expect.arrayContaining(["accounts_current", "remote_prospects_current", "contacts_current"]));
  });
  it("a failed read is flagged, never shown as none", async () => {
    vi.mocked(runCallSearch).mockResolvedValue({ ok: true, truncated: false, rows: [] });
    tables.failing = new Set(["contacts_current"]);
    vi.spyOn(console, "error").mockImplementation(() => {});
    const j = await (await GET(req("acme"))).json();
    expect(j.revenueFailed).toBe(true);
  });
});

describe("GET /api/search — files and messages (review 2026-12-14)", () => {
  it("a failed files or messages read is flagged, never shown as none", async () => {
    vi.mocked(runCallSearch).mockResolvedValue({ ok: true, truncated: false, rows: [] });
    tables.failing = new Set(["chat_messages"]);
    vi.spyOn(console, "error").mockImplementation(() => {});
    const j = await (await GET(req("acme"))).json();
    expect(j.messagesFailed).toBe(true);
    expect(j.revenueFailed).toBe(false);
  });
  it("all reads fine: not flagged", async () => {
    vi.mocked(runCallSearch).mockResolvedValue({ ok: true, truncated: false, rows: [] });
    const j = await (await GET(req("acme"))).json();
    expect(j.messagesFailed).toBe(false);
  });
});

describe("GET /api/search — deals you co-own (0395)", () => {
  it("a co-owned deal matching the search is listed, read pinned to your company and exactly your co-owned ids; one you can already read isn't listed twice", async () => {
    vi.mocked(runCallSearch).mockResolvedValue({ ok: true, truncated: false, rows: [] });
    tables.rows = { remote_prospects_current: [{ id: "d1", name: "Acme rollout", organization: "Acme", status: "open" }] };
    co.ids = ["d1", "d9"];
    co.rows = [{ id: "d1", name: "Acme rollout", organization: "Acme", status: "open" }, { id: "d9", name: "Acme expansion", organization: "Acme", status: "open" }];
    const j = await (await GET(req("acme"))).json();
    expect(j.deals.map((d: { id: string }) => d.id)).toEqual(["d1", "d9"]);
    expect(co.calls).toContainEqual(["eq", ["company_id", "co1"]]);
    expect(co.calls).toContainEqual(["in", ["id", ["d1", "d9"]]]);
    expect(j.revenueFailed).toBe(false);
  });
  it("no co-owned deals: no extra read", async () => {
    vi.mocked(runCallSearch).mockResolvedValue({ ok: true, truncated: false, rows: [] });
    co.ids = [];
    await GET(req("acme"));
    expect(co.calls).toEqual([]);
  });
  it("a failed co-owner check or read is flagged, never shown as none", async () => {
    vi.mocked(runCallSearch).mockResolvedValue({ ok: true, truncated: false, rows: [] });
    vi.spyOn(console, "error").mockImplementation(() => {});
    co.ids = null;
    expect((await (await GET(req("acme"))).json()).revenueFailed).toBe(true);
    co.ids = ["d9"];
    co.fail = true;
    expect((await (await GET(req("acme"))).json()).revenueFailed).toBe(true);
  });
});

describe("GET /api/search — a contact links to its account only when you can open it", () => {
  it("an account the caller can read is open; one RLS hides is not", async () => {
    vi.mocked(runCallSearch).mockResolvedValue({ ok: true, truncated: false, rows: [] });
    tables.rows = { contacts_current: [{ id: "c1", name: "Sam", title: null, account_id: "a1" }, { id: "c2", name: "Sami", title: null, account_id: "a2" }, { id: "c3", name: "Samo", title: null, account_id: null }], accounts_current: [{ id: "a1" }] };
    const j = await (await GET(req("sam"))).json();
    expect(j.contacts.map((c: { id: string; accountOpen: boolean }) => [c.id, c.accountOpen])).toEqual([["c1", true], ["c2", false], ["c3", false]]);
    expect(j.revenueFailed).toBe(false);
  });
  it("a failed account check links none and is flagged", async () => {
    vi.mocked(runCallSearch).mockResolvedValue({ ok: true, truncated: false, rows: [] });
    vi.spyOn(console, "error").mockImplementation(() => {});
    tables.rows = { contacts_current: [{ id: "c1", name: "Sam", title: null, account_id: "a1" }] };
    tables.failingByIds = new Set(["accounts_current"]); // the account check fails; the account name search doesn't
    const j = await (await GET(req("sam"))).json();
    expect(j.contacts[0].accountOpen).toBe(false);
    expect(j.revenueFailed).toBe(true);
  });
});
