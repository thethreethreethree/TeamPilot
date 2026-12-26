import { describe, it, expect, vi } from "vitest";
import { accountDetail } from "../accounts";
import { byActivity } from "../accountPriority";

/**
 * C-ENG-25 (2026-12-26): each of an account's people carries the deals they are on now, so the account page can put them
 * in a flow. Pinned: every deal is asked about, won and lost too (review round 54: a flow is not limited to open deals),
 * removed people are left out by the query, a person's deals come open first and then in the deals' order, someone on
 * none gets [], and a failed read is null for everyone (the page says it couldn't check); the account itself still loads.
 */
const fake = (opts: { linksFail?: boolean; links?: unknown[]; deals?: unknown[] } = {}) => {
  const ins: Array<[string, string, unknown]> = [];
  const neqs: Array<[string, string, unknown]> = [];
  const data: Record<string, unknown> = {
    accounts_current: { id: "a1", name: "Acme", created_at: "2026-11-01T00:00:00Z" },
    remote_prospects_current: opts.deals ?? [
      { id: "d1", rep_id: "r1", status: "open" },
      { id: "d2", rep_id: "r1", status: "won" },
      { id: "d3", rep_id: "r1", status: "open" },
    ],
    contacts_current: [{ id: "c1", name: "Ann" }, { id: "c2", name: "Bob" }, { id: "c3", name: "Cy" }],
    deal_contacts_current: opts.links ?? [
      { prospect_id: "d3", contact_id: "c1", role: "champion" },
      { prospect_id: "d1", contact_id: "c1", role: "other" },
      { prospect_id: "d1", contact_id: "c2", role: "economic_buyer" },
      { prospect_id: "d2", contact_id: "c2", role: "champion" },
      { prospect_id: "d2", contact_id: "c1", role: "champion" },
    ],
  };
  const from = (table: string) => {
    const q: Record<string, unknown> = {};
    for (const m of ["select", "eq", "limit", "is", "range", "order"]) q[m] = () => q;
    q.in = (c: string, v: unknown) => (ins.push([table, c, v]), q);
    q.neq = (c: string, v: unknown) => (neqs.push([table, c, v]), q);
    q.maybeSingle = async () => ({ data: data[table], error: null });
    q.then = (r: (v: unknown) => unknown) => r(table === "deal_contacts_current" && opts.linksFail ? { data: null, error: { message: "boom" } } : { data: data[table] ?? [], error: null });
    return q;
  };
  return { db: { from } as never, ins, neqs };
};

describe("account contacts · the deals they are on (C-ENG-25)", () => {
  it("asks about every deal, without removed people, and lists each person's open ones first, then in the deals' order", async () => {
    const { db, ins, neqs } = fake();
    const r = await accountDetail(db, "a1");
    expect(ins).toContainEqual(["deal_contacts_current", "prospect_id", ["d1", "d2", "d3"]]);
    expect(neqs).toContainEqual(["deal_contacts_current", "role", "removed"]);
    const by = Object.fromEntries(r!.contacts.map((c) => [c.id, c.dealIds]));
    // c1 is on the won d2 (listed before d1 in the links) and on open d3 and d1: open first, in the deals' order.
    expect(by).toEqual({ c1: ["d1", "d3", "d2"], c2: ["d1", "d2"], c3: [] });
  });
  it("a failed read is null for everyone, and the account still loads", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const r = await accountDetail(fake({ linksFail: true }).db, "a1");
    expect(r!.account.name).toBe("Acme");
    expect(r!.contacts.map((c) => c.dealIds)).toEqual([null, null, null]);
    expect(err).toHaveBeenCalled();
    err.mockRestore();
  });
  it("an account with only a won deal still offers it (review round 54)", async () => {
    const { db, ins } = fake({ deals: [{ id: "d2", rep_id: "r1", status: "won" }], links: [{ prospect_id: "d2", contact_id: "c2", role: "champion" }, { prospect_id: "d2", contact_id: "c1", role: "other" }] });
    const r = await accountDetail(db, "a1");
    expect(ins).toContainEqual(["deal_contacts_current", "prospect_id", ["d2"]]);
    expect(Object.fromEntries(r!.contacts.map((c) => [c.id, c.dealIds]))).toEqual({ c1: ["d2"], c2: ["d2"], c3: [] });
  });
  it("with no deal at all nothing is read and everyone is on none", async () => {
    const { db, ins } = fake({ deals: [] });
    const r = await accountDetail(db, "a1");
    expect(ins.some(([t]) => t === "deal_contacts_current")).toBe(false);
    expect(r!.contacts.map((c) => c.dealIds)).toEqual([[], [], []]);
  });
});

describe("byActivity (C-ENG-25 Most active)", () => {
  it("highest score first, an unread score below a real 0, ties by two-way calls then name; a copy", () => {
    const rows = [
      { name: "B", activity: { score: 40, calls90: 2 } },
      { name: "None" },
      { name: "Zero", activity: { score: 0, calls90: 0 } },
      { name: "A", activity: { score: 40, calls90: 2 } },
      { name: "More", activity: { score: 40, calls90: 5 } },
      { name: "Top", activity: { score: 90, calls90: 1 } },
    ];
    const out = byActivity(rows);
    expect(out.map((r) => r.name)).toEqual(["Top", "More", "A", "B", "Zero", "None"]);
    expect(rows[0]!.name).toBe("B");
  });
});
