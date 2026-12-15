import { describe, it, expect } from "vitest";
import { RENEWAL_ALERT_DAYS, renewalOwners, renewalQuestion, renewalsDue, sendRenewalAlerts } from "../renewals";

/** Renewal alerts (0479; C-ACCT-08): an open renewal deal whose close date is today up to 30 days out. */
const deal = (o: Record<string, unknown> = {}) => ({ id: "d1", repId: "r1", status: "open" as const, closeDate: "2026-12-20", dealType: "renewal" as const, split: null, ...o });
const DAY = "2026-12-13";

describe("the rule", () => {
  it("due: open, renewal, close date from today to 30 days out", () => {
    expect(RENEWAL_ALERT_DAYS).toBe(30);
    expect(renewalsDue([deal({ closeDate: DAY })], DAY)).toHaveLength(1);
    expect(renewalsDue([deal({ closeDate: "2027-01-12" })], DAY)).toHaveLength(1); // day 30
  });
  it("not due: past, beyond 30 days, not a renewal, closed, no or bad date", () => {
    expect(renewalsDue([deal({ closeDate: "2026-12-12" })], DAY)).toEqual([]);
    expect(renewalsDue([deal({ closeDate: "2027-01-13" })], DAY)).toEqual([]);
    expect(renewalsDue([deal({ dealType: "upsell" }), deal({ dealType: null })], DAY)).toEqual([]);
    expect(renewalsDue([deal({ status: "won" }), deal({ status: "lost" })], DAY)).toEqual([]);
    expect(renewalsDue([deal({ closeDate: null }), deal({ closeDate: "soon" })], DAY)).toEqual([]);
  });
  it("oldest close date first", () => {
    expect(renewalsDue([deal({ id: "b", closeDate: "2026-12-30" }), deal({ id: "a", closeDate: "2026-12-14" })], DAY).map((d) => d.id)).toEqual(["a", "b"]);
  });
  it("owners: the rep and anyone with a share of the split", () => {
    expect(renewalOwners({ repId: "r1", split: null })).toEqual(["r1"]);
    expect(renewalOwners({ repId: "r1", split: [{ userId: "r1", pct: 60 }, { userId: "r2", pct: 40 }, { userId: "r3", pct: 0 }] })).toEqual(["r1", "r2"]);
  });
  it("the draft question: the rep writes TO the customer, from what was said, inventing nothing", () => {
    const q = renewalQuestion({ contactName: "Dana Smith", closeDate: "2027-01-10" });
    expect(q).toMatch(/AS the rep .* TO Dana Smith/);
    expect(q).toMatch(/on 2027-01-10/);
    expect(q).toMatch(/Never invent a price, discount, date, name, result or promise/);
    expect(renewalQuestion({ contactName: null, closeDate: null })).toMatch(/TO the customer.*\n.*renewal soon/);
  });
});

function fakeAdmin(o: { people?: unknown[]; peopleErr?: boolean; insertError?: (row: Record<string, unknown>) => { code: string; message: string } | null }) {
  const inserts: Array<Record<string, unknown>> = [];
  const filters: Array<[string, string, unknown]> = [];
  let reads = 0;
  const admin = {
    from: (table: string) => {
      const q: Record<string, unknown> = {};
      q.select = () => q;
      q.order = () => q;
      q.range = () => q;
      for (const m of ["eq", "in"]) q[m] = (k: string, v: unknown) => (filters.push([table, k, v]), q);
      q.then = (res: (v: unknown) => unknown) => (reads++, res(o.peopleErr ? { data: null, error: { message: "boom" } } : { data: o.people ?? [], error: null }));
      q.insert = async (row: Record<string, unknown>) => (inserts.push(row), { error: o.insertError?.(row) ?? null });
      return q;
    },
  };
  return { admin: admin as never, inserts, filters, reads: () => reads };
}

describe("sendRenewalAlerts", () => {
  it("tells each active owner of each due renewal once, pinned to the company; nothing names the deal", async () => {
    const f = fakeAdmin({ people: [{ id: "r1", status: "active" }, { id: "r2", status: "removed" }] });
    const n = await sendRenewalAlerts(f.admin, "co1", [deal({ split: [{ userId: "r1", pct: 50 }, { userId: "r2", pct: 50 }] }), deal({ id: "d2", dealType: "upsell" })], DAY);
    expect(n).toBe(1);
    expect(f.inserts).toEqual([{ company_id: "co1", recipient_id: "r1", agent_id: "r1", type: "renewal_due", payload: { deal_id: "d1", close_date: "2026-12-20" } }]);
    expect(f.filters).toContainEqual(["profiles", "company_id", "co1"]);
  });
  it("nothing due: no read at all", async () => {
    const f = fakeAdmin({});
    expect(await sendRenewalAlerts(f.admin, "co1", [deal({ dealType: null })], DAY)).toBe(0);
    expect(f.reads()).toBe(0);
  });
  it("already told (23505) isn't counted and the rest still go; a failed people read is null", async () => {
    const f = fakeAdmin({ people: [{ id: "r1", status: "active" }], insertError: (row) => ((row.payload as { deal_id: string }).deal_id === "d1" ? { code: "23505", message: "dup" } : null) });
    expect(await sendRenewalAlerts(f.admin, "co1", [deal(), deal({ id: "d2" })], DAY)).toBe(1);
    expect(await sendRenewalAlerts(fakeAdmin({ peopleErr: true }).admin, "co1", [deal()], DAY)).toBeNull();
  });
});
