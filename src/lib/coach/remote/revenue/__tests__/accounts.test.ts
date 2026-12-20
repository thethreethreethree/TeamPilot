import { describe, it, expect } from "vitest";
import { AccountReadError, accountSegments, contactsOfAccount, listAccounts } from "../accounts";

/** A database function result the reader pages (0563): order is a no-op here, range slices the rows. */
const paged = (res: { data: unknown[] | null; error: unknown }) => {
  const q: Record<string, unknown> = {};
  q.order = () => q;
  q.range = async (f: number, t: number) => (res.error ? res : { data: (res.data ?? []).slice(f, t + 1), error: null });
  return q;
};
/** The accounts list (0370, 0375): roll-ups from the deals in view, activity from two-way calls, a failed read throws. */
function db(o: { deals: unknown[]; accounts: unknown[]; contacts?: unknown[]; activity?: unknown[]; events?: unknown[]; fail?: string }) {
  const from = (table: string) => {
    const q: Record<string, unknown> = {};
    for (const m of ["select", "not", "order", "limit", "eq", "in", "ilike"]) q[m] = () => q;
    const data = table === "remote_prospects_current" ? o.deals : table === "accounts_current" ? o.accounts : table === "contacts_current" ? (o.contacts ?? []) : table === "remote_prospect_events_now" ? (o.events ?? []) : [];
    const res = o.fail === table ? { data: null, error: { message: "boom" } } : { data, error: null };
    q.then = (r: (v: unknown) => unknown) => Promise.resolve(r(res));
    q.range = (fromRow: number) => Promise.resolve(fromRow > 0 ? { data: [], error: null } : res);
    return q;
  };
  const rpc = () => paged(o.fail === "activity" ? { data: null, error: { message: "boom" } } : { data: o.activity ?? [], error: null });
  return { from, rpc } as never;
}
const recent = new Date(Date.now() - 3 * 86_400_000).toISOString();

describe("listAccounts", () => {
  it("rolls up the deals in view and reads activity from two-way calls", async () => {
    const r = await listAccounts(db({
      deals: [
        { id: "d1", rep_id: "me", account_id: "a1", status: "open", amount: 500, last_call_at: recent, created_at: recent },
        { id: "d2", rep_id: "me", account_id: "a1", status: "won", amount: 900, last_call_at: null, created_at: recent },
      ],
      accounts: [{ id: "a1", name: "Acme", created_at: recent, created_by: "me" }],
      contacts: [{ id: "c1", account_id: "a1" }],
      activity: [{ account_id: "a1", call_at: recent }],
    }), "me", "mine");
    expect(r.accounts[0]).toMatchObject({ id: "a1", openDeals: 1, openAmount: 500, wonDeals: 1, contacts: 1, activity: { calls90: 1 } });
    expect(r.accounts[0]!.activity.level).not.toBe("inactive");
  });
  it("counts every two-way call, past the 1,000 rows one request returns (review 2026-12-20)", async () => {
    const activity = Array.from({ length: 1500 }, (_, i) => ({ account_id: "a1", session_id: `s${i}`, call_at: recent }));
    const r = await listAccounts(db({ deals: [], accounts: [{ id: "a1", name: "Acme", created_at: recent, created_by: "me" }], activity }), "me", "mine");
    expect(r.accounts[0]!.activity.calls90).toBe(1500);
  });
  it("a rep view's figures come from every deal on the account the caller can see, not only the rep's (review 2026-12-20)", async () => {
    const deals = [
      { id: "d1", rep_id: "me", account_id: "a1", status: "lost", amount: 100, last_call_at: null, created_at: recent },
      { id: "d2", rep_id: "pat", account_id: "a1", status: "open", amount: 700, last_call_at: null, created_at: recent },
      { id: "d3", rep_id: "pat", account_id: "a1", status: "won", amount: 900, last_call_at: null, created_at: recent },
    ];
    const from = (table: string) => {
      const q: Record<string, unknown> = {};
      let rep: string | null = null;
      for (const m of ["select", "not", "order", "limit", "in", "ilike"]) q[m] = () => q;
      q.eq = (c: string, v: string) => ((c === "rep_id" ? (rep = v) : null), q);
      const rows = () => (table === "remote_prospects_current" ? deals.filter((d) => !rep || d.rep_id === rep) : table === "accounts_current" ? [{ id: "a1", name: "Acme", created_at: recent, created_by: "pat" }] : []);
      q.then = (r: (v: unknown) => unknown) => Promise.resolve(r({ data: rows(), error: null }));
      q.range = (fromRow: number) => Promise.resolve({ data: fromRow > 0 ? [] : rows(), error: null });
      return q;
    };
    const r = await listAccounts({ from, rpc: () => paged({ data: [], error: null }) } as never, "me", "mine");
    expect(r.accounts[0]).toMatchObject({ id: "a1", openDeals: 1, openAmount: 700, wonDeals: 1, lostDeals: 1 });
    expect(r.accounts[0]!.reps.sort()).toEqual(["me", "pat"]);
  });
  it("an account with no two-way calls is inactive, not missing", async () => {
    const r = await listAccounts(db({ deals: [], accounts: [{ id: "a2", name: "Quiet", created_at: recent, created_by: "me" }] }), "me", "mine");
    expect(r.accounts[0]!.activity).toEqual({ level: "inactive", score: 0, calls90: 0 });
  });
  it("a failed activity or contacts read throws (never an empty or quiet list)", async () => {
    const base = { deals: [], accounts: [{ id: "a2", name: "Q", created_at: recent, created_by: "me" }] };
    await expect(listAccounts(db({ ...base, fail: "activity" }), "me", "mine")).rejects.toBeInstanceOf(AccountReadError);
    await expect(listAccounts(db({ ...base, fail: "contacts_current" }), "me", "mine")).rejects.toBeInstanceOf(AccountReadError);
  });
});

describe("listAccounts — every deal of a listed account (review 2026-12-14)", () => {
  it("team scope: 1,200 deals on one account all count, and the list is not called capped", async () => {
    const deals = Array.from({ length: 1200 }, (_, n) => ({ id: `d${n}`, rep_id: "r1", account_id: "a1", status: n < 1100 ? "won" : "open", amount: 1, last_call_at: null, created_at: recent }));
    const pages = (rows: unknown[]) => {
      const from = (table: string) => {
        const q: Record<string, unknown> = {};
        for (const m of ["select", "not", "order", "limit", "eq", "in", "ilike"]) q[m] = () => q;
        const all = table === "remote_prospects_current" ? rows : table === "accounts_current" ? [{ id: "a1", name: "Big", created_at: recent, created_by: "x" }] : [];
        q.then = (r: (v: unknown) => unknown) => Promise.resolve(r({ data: all, error: null }));
        q.range = (f: number, t: number) => Promise.resolve({ data: all.slice(f, t + 1), error: null });
        return q;
      };
      return { from, rpc: () => paged({ data: [], error: null }) } as never;
    };
    const r = await listAccounts(pages(deals), "me", "team");
    expect(r.accounts[0]).toMatchObject({ id: "a1", wonDeals: 1100, openDeals: 100 });
    expect(r.capped).toBe(false);
  });
  it("a failed deal page throws, never a short count", async () => {
    const base = { deals: [], accounts: [{ id: "a1", name: "Acme", created_at: recent, created_by: "me" }] };
    await expect(listAccounts(db({ ...base, fail: "remote_prospects_current" }), "me", "team")).rejects.toBeInstanceOf(AccountReadError);
    await expect(listAccounts(db({ ...base, fail: "remote_prospects_current" }), "me", "mine")).rejects.toBeInstanceOf(AccountReadError);
  });
});

describe("listAccounts — logged replies (E36)", () => {
  it("carries the newest reply across the account's deals and sorts by most recent contact", async () => {
    const r = await listAccounts(db({
      deals: [
        { id: "d1", rep_id: "me", account_id: "old", status: "open", amount: 1, last_call_at: "2026-08-01T00:00:00Z", last_reply_at: "2026-11-01T00:00:00Z", created_at: "2026-07-01T00:00:00Z" },
        { id: "d2", rep_id: "me", account_id: "old", status: "open", amount: 1, last_call_at: null, last_reply_at: "2026-12-05T00:00:00Z", created_at: "2026-07-01T00:00:00Z" },
        { id: "d3", rep_id: "me", account_id: "mid", status: "open", amount: 1, last_call_at: "2026-11-20T00:00:00Z", last_reply_at: null, created_at: "2026-07-01T00:00:00Z" },
      ],
      accounts: [
        { id: "mid", name: "Mid", created_at: "2026-07-01T00:00:00Z", created_by: "me" },
        { id: "old", name: "Old call, new reply", created_at: "2026-07-01T00:00:00Z", created_by: "me" },
      ],
    }), "me", "mine");
    expect(r.accounts.map((a) => a.id)).toEqual(["old", "mid"]);
    expect(r.accounts[0]).toMatchObject({ lastCallAt: "2026-08-01T00:00:00Z", lastReplyAt: "2026-12-05T00:00:00Z" });
    expect(r.accounts[1]!.lastReplyAt).toBeNull();
  });
});

describe("accountSegments (C-ACCT-02)", () => {
  const d = (id: string, status: string, o: Record<string, unknown> = {}) => ({ id, status, amount: null, close_date: null, created_at: "2026-01-01T00:00:00Z", ...o });
  it("won value, the earliest open renewal date, and churned when the newest renewal was lost with nothing open", () => {
    const types = new Map([["r1", "renewal"], ["r2", "renewal"], ["r3", "renewal"]]);
    expect(accountSegments([d("w", "won", { amount: 700 }), d("w2", "won", { amount: 300 }), d("r1", "open", { close_date: "2027-03-01" }), d("r2", "open", { close_date: "2027-01-15" })], types))
      .toEqual({ wonAmount: 1000, renewalDueOn: "2027-01-15", churned: false });
    expect(accountSegments([d("r1", "won", { created_at: "2025-01-01T00:00:00Z" }), d("r3", "lost", { created_at: "2026-01-01T00:00:00Z" })], types).churned).toBe(true);
    // A later renewal won, or an open deal of any kind, is not churned.
    expect(accountSegments([d("r3", "lost", { created_at: "2025-01-01T00:00:00Z" }), d("r1", "won", { created_at: "2026-01-01T00:00:00Z" })], types).churned).toBe(false);
    expect(accountSegments([d("r3", "lost"), d("x", "open")], types).churned).toBe(false);
    // A lost deal that isn't a renewal is not churn; an undated open renewal has no due date.
    expect(accountSegments([d("x", "lost"), d("r1", "open")], new Map([["r1", "renewal"]]))).toEqual({ wonAmount: 0, renewalDueOn: null, churned: false });
  });
  it("listAccounts reads each deal's type and a failed read throws", async () => {
    const base = {
      deals: [{ id: "r1", rep_id: "me", account_id: "a1", status: "open", amount: 100, close_date: "2027-01-10", last_call_at: null, created_at: recent }],
      accounts: [{ id: "a1", name: "Acme", created_at: recent, created_by: "me" }],
    };
    const r = await listAccounts(db({ ...base, events: [{ id: 1, prospect_id: "r1", kind: "deal_type", value: { type: "renewal" }, created_at: recent }] }), "me", "mine");
    expect(r.accounts[0]).toMatchObject({ renewalDueOn: "2027-01-10", churned: false, wonAmount: 0 });
    await expect(listAccounts(db({ ...base, fail: "remote_prospect_events_now" }), "me", "mine")).rejects.toBeInstanceOf(AccountReadError);
  });
});

describe("listAccounts — a rep's accounts are read by id, not from the company's newest 1,000 (pipeline review 2026-12-20)", () => {
  // A mock that applies the filters the read uses: in("id"), eq("created_by"), limit and range.
  const filtered = (accounts: Array<{ id: string; name: string; created_at: string; created_by: string }>, deals: unknown[]) => {
    const from = (table: string) => {
      let rows: Array<Record<string, unknown>> = table === "accounts_current" ? [...accounts].sort((x, y) => (x.created_at < y.created_at ? 1 : -1)) : table === "remote_prospects_current" ? (deals as Array<Record<string, unknown>>) : [];
      const q: Record<string, unknown> = {};
      for (const m of ["select", "not", "order", "ilike"]) q[m] = () => q;
      q.eq = (c: string, v: unknown) => ((rows = rows.filter((r) => r[c] === v)), q);
      q.in = (c: string, vs: unknown[]) => ((rows = rows.filter((r) => vs.includes(r[c]))), q);
      q.limit = (n: number) => ((rows = rows.slice(0, n)), q);
      q.then = (r: (v: unknown) => unknown) => Promise.resolve(r({ data: rows, error: null }));
      q.range = (f: number, t: number) => Promise.resolve({ data: rows.slice(f, t + 1), error: null });
      return q;
    };
    return { from, rpc: () => paged({ data: [], error: null }) } as never;
  };
  const newer = Array.from({ length: 1000 }, (_, n) => ({ id: `n${n}`, name: `New ${n}`, created_at: `2026-12-${String(1 + (n % 19)).padStart(2, "0")}T00:00:00Z`, created_by: "other" }));
  const old = { id: "old", name: "Old Co", created_at: "2025-01-01T00:00:00Z", created_by: "other" };
  const deal = { id: "d1", rep_id: "r1", account_id: "old", status: "open", amount: 300, last_call_at: null, created_at: "2025-01-02T00:00:00Z" };
  it("one rep's view lists their old account and is not called capped", async () => {
    const r = await listAccounts(filtered([...newer, old], [deal]), "me", "r1");
    expect(r.accounts.map((a) => a.id)).toEqual(["old"]);
    expect(r.accounts[0]).toMatchObject({ openDeals: 1, openAmount: 300 });
    expect(r.capped).toBe(false);
  });
  it("mine adds the accounts I made with no deal yet, past the company's newest 1,000", async () => {
    const mineOld = { id: "made", name: "Made by me", created_at: "2025-02-01T00:00:00Z", created_by: "me" };
    const r = await listAccounts(filtered([...newer, old, mineOld], [{ ...deal, rep_id: "me" }]), "me", "mine");
    expect(r.accounts.map((a) => a.id).sort()).toEqual(["made", "old"]);
    expect(r.capped).toBe(false);
  });
  it("the team view is still the company's newest 1,000 and says so", async () => {
    const r = await listAccounts(filtered([...newer, old], [deal]), "me", "team");
    expect(r.accounts).toHaveLength(1000);
    expect(r.capped).toBe(true);
  });
  it("named ids (the filtered list Ask is about) are read by id, past the team's newest 1,000 (review 2026-12-20, finding 5)", async () => {
    const r = await listAccounts(filtered([...newer, old], [deal]), "me", "team", undefined, ["old", "n3", "gone"]);
    expect(r.accounts.map((a) => a.id).sort()).toEqual(["n3", "old"]);
    expect(r.capped).toBe(false);
  });
  it("named ids in a rep view keep only that rep's accounts", async () => {
    const r = await listAccounts(filtered([...newer, old], [deal]), "me", "r1", undefined, ["old", "n3"]);
    expect(r.accounts.map((a) => a.id)).toEqual(["old"]);
  });
});

describe("contactsOfAccount — every contact, not the first 500 by name (review 2026-12-20)", () => {
  const paged = (rows: unknown[], fail = false) => ({
    from: () => {
      const q: Record<string, unknown> = {};
      for (const m of ["select", "eq", "order"]) q[m] = () => q;
      q.limit = (n: number) => ({ then: (r: (v: unknown) => unknown) => Promise.resolve(r({ data: rows.slice(0, n), error: null })) });
      q.range = async (f: number, t: number) => (fail && f > 0 ? { data: null, error: { message: "boom" } } : { data: rows.slice(f, t + 1), error: null });
      return q;
    },
  }) as never;
  const people = Array.from({ length: 1520 }, (_, n) => ({ id: `c${n}`, name: `Person ${String(n).padStart(4, "0")}`, title: null, account_id: "a1" }));
  it("an account with 1,520 contacts lists all of them, the last name included", async () => {
    const r = await contactsOfAccount(paged(people), "a1");
    expect(r).toHaveLength(1520);
    expect(r.at(-1)!.name).toBe("Person 1519");
  });
  it("a failed later page throws, never a short list", async () => {
    await expect(contactsOfAccount(paged(people, true), "a1")).rejects.toBeInstanceOf(AccountReadError);
  });
});
