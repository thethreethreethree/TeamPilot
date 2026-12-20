import { describe, it, expect } from "vitest";
import { AccountReadError, contactDetail } from "../accounts";

/**
 * One contact (gap C-ACCT-13). Pinned: the deals they're on now (a deal they left isn't listed, but leaving it is on the
 * timeline), their calls, and changes to their details, newest first; a deal the caller can't see is nowhere; a contact
 * the caller can't see is null; a failed read throws, never an empty page.
 */
const fake = (opts: { fail?: string; contact?: unknown; over?: Record<string, unknown> } = {}) => {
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
    // The current role per deal (review 2026-12-20): the view's one row per deal.
    deal_contacts_current: [{ prospect_id: "d1", role: "champion" }, { prospect_id: "d2", role: "removed" }, { prospect_id: "d9", role: "user" }],
    remote_prospects_current: [
      { id: "d1", name: "Roof", status: "open", stage_label: "Demo", amount: "5000", close_date: "2026-12-30" },
      { id: "d2", name: "Gutters", status: "lost", stage_label: null, amount: null, close_date: null },
    ],
    call_contacts_current: [{ session_id: "s1" }],
    coaching_sessions: [{ id: "s1", client_label: "Dana", context: "video", started_at: "2026-12-06T10:00:00Z" }],
    contact_events: [{ kind: "title", created_at: "2026-12-01T00:00:00Z" }],
    ...opts.over,
  };
  const from = (table: string) => {
    const q: Record<string, unknown> = {};
    let kind: string | null = null;
    let ids: unknown[] | null = null;
    let lim = Infinity;
    for (const m of ["select", "order"]) q[m] = () => q;
    q.eq = (c: string, v: string) => ((c === "kind" ? (kind = v) : null), q);
    q.in = (c: string, v: unknown[]) => ((c === "id" ? (ids = v) : null), q);
    q.limit = (n: number) => ((lim = n), q);
    const rows = () => {
      let d = data[table];
      if (Array.isArray(d)) {
        if (kind) d = (d as Array<{ kind?: string }>).filter((x) => x.kind === kind);
        if (ids && (table === "remote_prospects_current" || table === "coaching_sessions")) d = (d as Array<{ id: string }>).filter((x) => ids!.includes(x.id));
        d = (d as unknown[]).slice(0, lim);
      }
      return d;
    };
    const res = () => (opts.fail === table ? { data: null, error: { message: "boom" } } : { data: rows(), error: null });
    q.maybeSingle = async () => res();
    q.then = (r: (v: unknown) => unknown) => r(res());
    q.range = async (f: number, t: number) => {
      const r = res();
      return Array.isArray(r.data) ? { data: (r.data as unknown[]).slice(f, t + 1), error: null } : r;
    };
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
    for (const t of ["contacts_current", "deal_contacts", "deal_contacts_current", "call_contacts_current", "contact_events", "remote_prospects_current", "coaching_sessions"]) {
      await expect(contactDetail(fake({ fail: t }), "k1")).rejects.toBeInstanceOf(AccountReadError);
    }
  });
  it("every current deal is listed, the toggle reads its own latest event, and calls survive the timeline cut (review 2026-12-20)", async () => {
    const many = Array.from({ length: 250 }, (_, n) => `m${String(n).padStart(3, "0")}`);
    const r = (await contactDetail(fake({ over: {
      // 300 newest raw rows are all role changes on one deal; the 250 deals they joined long ago are older than the window.
      deal_contacts: Array.from({ length: 300 }, (_, n) => ({ prospect_id: "d1", role: n % 2 ? "user" : "champion", created_at: `2026-12-0${1 + (n % 9)}T00:00:00Z` })),
      deal_contacts_current: [{ prospect_id: "d1", role: "champion" }, ...many.map((id) => ({ prospect_id: id, role: "user" }))],
      remote_prospects_current: [{ id: "d1", name: "Roof", status: "open", stage_label: null, amount: null, close_date: null }, ...many.map((id) => ({ id, name: `Deal ${id}`, status: "open", stage_label: null, amount: null, close_date: null }))],
      // The do-not-contact flag set long ago, behind 200 newer detail edits.
      contact_events: [...Array.from({ length: 200 }, () => ({ kind: "title", created_at: "2026-12-09T00:00:00Z" })), { kind: "do_not_contact", value: { on: true }, created_at: "2026-01-01T00:00:00Z" }],
      call_contacts_current: [{ session_id: "s1" }],
      coaching_sessions: [{ id: "s1", client_label: "Dana", context: "video", started_at: "2026-06-01T00:00:00Z" }],
    } }), "k1"))!;
    expect(r.deals).toHaveLength(251);
    expect(r.doNotContactFlag).toEqual({ on: true, at: "2026-01-01T00:00:00Z" });
    // 300 deal moves + 200 edits are newer than the call: it is cut from the timeline but kept in calls.
    expect(r.timeline.some((i) => i.kind === "call")).toBe(false);
    expect(r.calls.map((i) => (i as { sessionId: string }).sessionId)).toEqual(["s1"]);
    expect(r.timelineTotal).toBe(501);
  });
  it("lists every call they were on, past the 500 links and 300 calls it used to read (review 2026-12-20)", async () => {
    const n = 1600;
    const sids = Array.from({ length: n }, (_, k) => `s${String(k).padStart(4, "0")}`);
    const r = await contactDetail(
      fake({
        over: {
          call_contacts_current: sids.map((session_id) => ({ session_id })),
          coaching_sessions: sids.map((id, k) => ({ id, client_label: null, context: "phone", started_at: new Date(Date.UTC(2026, 0, 1) + k * 3_600_000).toISOString() })),
        },
      }),
      "k1",
    );
    expect(r!.calls).toHaveLength(n);
    expect(new Set(r!.calls.map((c) => c.sessionId)).size).toBe(n);
    expect(r!.calls[0]!.sessionId).toBe("s1599");
  });
});
