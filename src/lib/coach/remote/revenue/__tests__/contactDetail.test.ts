import { describe, it, expect } from "vitest";
import { AccountReadError, contactDetail } from "../accounts";

/**
 * One contact (gap C-ACCT-13). Pinned: the deals they're on now (a deal they left isn't listed, but leaving it is on the
 * timeline), their calls, and changes to their details, newest first; a deal the caller can't see is nowhere; a contact
 * the caller can't see is null; a failed read throws, never an empty page.
 */
const fake = (opts: { fail?: string; contact?: unknown } = {}) => {
  const data: Record<string, unknown> = {
    contacts_current: "contact" in opts ? opts.contact : { id: "k1", name: "Dana", title: "VP Sales", account_id: "a1", email: "d@x.co", phone: null, created_at: "2026-11-01T00:00:00Z" },
    accounts_current: { id: "a1", name: "Acme" },
    // Newest first: on d1 as champion now (was user); taken off d2; d9 is a deal the caller can't see.
    deal_contacts: [
      { prospect_id: "d1", role: "champion", created_at: "2026-12-05T00:00:00Z" },
      { prospect_id: "d2", role: "removed", created_at: "2026-12-04T00:00:00Z" },
      { prospect_id: "d9", role: "user", created_at: "2026-12-03T00:00:00Z" },
      { prospect_id: "d1", role: "user", created_at: "2026-12-02T00:00:00Z" },
      { prospect_id: "d2", role: "other", created_at: "2026-11-20T00:00:00Z" },
    ],
    remote_prospects_current: [
      { id: "d1", name: "Roof", status: "open", stage_label: "Demo", amount: "5000", close_date: "2026-12-30" },
      { id: "d2", name: "Gutters", status: "lost", stage_label: null, amount: null, close_date: null },
    ],
    call_contacts_current: [{ session_id: "s1" }],
    coaching_sessions: [{ id: "s1", client_label: "Dana", context: "video", started_at: "2026-12-06T10:00:00Z" }],
    contact_events: [{ kind: "title", created_at: "2026-12-01T00:00:00Z" }],
  };
  const from = (table: string) => {
    const q: Record<string, unknown> = {};
    for (const m of ["select", "eq", "order", "limit", "in"]) q[m] = () => q;
    const res = () => (opts.fail === table ? { data: null, error: { message: "boom" } } : { data: data[table], error: null });
    q.maybeSingle = async () => res();
    q.then = (r: (v: unknown) => unknown) => r(res());
    return q;
  };
  return { from } as never;
};

describe("contactDetail", () => {
  it("lists the deals they're on now, and a timeline of calls, deal moves and detail changes, newest first", async () => {
    const r = (await contactDetail(fake(), "k1"))!;
    expect(r.contact).toMatchObject({ id: "k1", name: "Dana", title: "VP Sales", rank: "vp", email: "d@x.co", phone: null });
    expect(r.account).toEqual({ id: "a1", name: "Acme" });
    expect(r.deals).toEqual([{ id: "d1", name: "Roof", status: "open", stage: "Demo", amount: 5000, closeDate: "2026-12-30", role: "champion" }]);
    expect(r.timeline.map((i) => [i.kind, i.at.slice(0, 10)])).toEqual([
      ["call", "2026-12-06"], ["deal", "2026-12-05"], ["deal", "2026-12-04"], ["deal", "2026-12-02"], ["deal", "2026-11-20"], ["change", "2026-12-01"],
    ].sort((a, b) => b[1]!.localeCompare(a[1]!)));
    // d9 (not visible) appears nowhere; the deal they left is named on the timeline.
    expect(JSON.stringify(r)).not.toContain("d9");
    expect(r.dealNames).toEqual({ d1: "Roof", d2: "Gutters" });
  });
  it("a contact the caller can't see is null; a failed read throws", async () => {
    expect(await contactDetail(fake({ contact: null }), "k1")).toBeNull();
    for (const t of ["contacts_current", "deal_contacts", "call_contacts_current", "contact_events", "remote_prospects_current", "coaching_sessions"]) {
      await expect(contactDetail(fake({ fail: t }), "k1")).rejects.toBeInstanceOf(AccountReadError);
    }
  });
});
