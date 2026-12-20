import { describe, it, expect } from "vitest";
import { AccountReadError, accountDetail } from "../accounts";

/**
 * The account timeline with activities logged from other tools (0438, Gong F4.7). Pinned: each one lands on the
 * timeline at the time it happened, with its deal, kind and tool, in order with calls; only this account's deals are
 * asked for; a failed read of them throws — never a timeline quietly missing them.
 */
const fake = (opts: { actsFail?: boolean; acts?: unknown[]; tasks?: unknown[]; links?: unknown[]; people?: unknown[]; calls?: unknown[] } = {}) => {
  const ins: Array<[string, string, unknown]> = [];
  const orders: Array<[string, string, unknown]> = [];
  const data: Record<string, unknown> = {
    accounts_current: { id: "a1", name: "Acme", created_at: "2026-11-01T00:00:00Z" },
    remote_prospects_current: [{ id: "d1", rep_id: "r1" }, { id: "d2", rep_id: "r1" }],
    contacts_current: [],
    remote_prospect_calls: opts.calls ?? [{ prospect_id: "d1", session_id: "s1" }],
    remote_prospect_events: [],
    remote_prospect_tasks: opts.links ?? [],
    tasks: opts.tasks ?? [],
    call_contacts_current: opts.people ?? [],
    coaching_sessions: [{ id: "s1", client_label: null, context: "phone", started_at: "2026-12-02T10:00:00Z" }],
    deal_activities: opts.acts ?? [
      { prospect_id: "d2", kind: "email_received", occurred_at: "2026-12-03T09:00:00Z", source: "HubSpot" },
      { prospect_id: "d1", kind: "meeting_held", occurred_at: "2026-12-01T15:00:00Z", source: "Calendar" },
    ],
  };
  const from = (table: string) => {
    const q: Record<string, unknown> = {};
    for (const m of ["select", "eq", "limit", "is", "range"]) q[m] = () => q;
    q.order = (c: string, o?: unknown) => (orders.push([table, c, o]), q);
    q.in = (c: string, v: unknown) => (ins.push([table, c, v]), q);
    q.maybeSingle = async () => ({ data: data[table], error: null });
    q.then = (r: (v: unknown) => unknown) => r(table === "deal_activities" && opts.actsFail ? { data: null, error: { message: "boom" } } : { data: data[table], error: null });
    return q;
  };
  return { db: { from } as never, ins, orders };
};

describe("account timeline · activities", () => {
  it("keeps the NEWEST 1000 call and to-do links, not the oldest (review 2026-12-14)", async () => {
    const { db, orders } = fake();
    await accountDetail(db, "a1");
    expect(orders).toContainEqual(["remote_prospect_calls", "id", { ascending: false }]);
    expect(orders).toContainEqual(["remote_prospect_tasks", "id", { ascending: false }]);
  });
  it("says when there are more call links than it reads (Accounts review 2026-12-21)", async () => {
    expect((await accountDetail(fake().db, "a1"))!.callsCapped).toBe(false);
    const many = Array.from({ length: 1001 }, (_, i) => ({ prospect_id: "d1", session_id: `s${i}` }));
    expect((await accountDetail(fake({ calls: many }).db, "a1"))!.callsCapped).toBe(true);
  });
  it("puts each logged activity on the timeline by when it happened, with its deal and tool", async () => {
    const { db, ins } = fake();
    const r = await accountDetail(db, "a1");
    expect(r!.timeline.map((i) => i.kind)).toEqual(["activity", "call", "activity"]);
    expect(r!.timeline[0]).toEqual({ kind: "activity", at: "2026-12-03T09:00:00Z", dealId: "d2", what: "email_received", source: "HubSpot" });
    expect(ins).toContainEqual(["deal_activities", "prospect_id", ["d1", "d2"]]);
  });
  it("C-ACCT-17: each call carries the people linked to it, read only for this account's calls", async () => {
    const { db, ins } = fake({ people: [{ contact_id: "c1", session_id: "s1" }, { contact_id: "c2", session_id: "s1" }] });
    const r = await accountDetail(db, "a1");
    expect(r!.timeline.find((i) => i.kind === "call")).toMatchObject({ sessionId: "s1", contactIds: ["c1", "c2"] });
    expect(ins).toContainEqual(["call_contacts_current", "session_id", ["s1"]]);
    const none = await accountDetail(fake().db, "a1");
    expect(none!.timeline.find((i) => i.kind === "call")).toMatchObject({ contactIds: [] });
  });
  it("the calls come back apart from the timeline's 300 cut, with how many items there were (review 2026-12-20)", async () => {
    const acts = Array.from({ length: 300 }, (_, i) => ({ prospect_id: "d2", kind: "email_received", occurred_at: new Date(Date.UTC(2026, 11, 3) + i * 60_000).toISOString(), source: "HubSpot" }));
    const r = await accountDetail(fake({ acts }).db, "a1");
    expect(r!.timeline).toHaveLength(300);
    expect(r!.timeline.some((i) => i.kind === "call")).toBe(false);
    expect(r!.calls).toEqual([expect.objectContaining({ kind: "call", sessionId: "s1" })]);
    expect(r!.timelineTotal).toBe(301);
  });
  it("a failed read of them throws", async () => {
    const { db } = fake({ actsFail: true });
    await expect(accountDetail(db, "a1")).rejects.toBeInstanceOf(AccountReadError);
  });
  it("a to-do is closed by the shared verdict: Completed and Cancelled are closed, anything else open", async () => {
    const links = [{ prospect_id: "d1", task_id: "t1" }, { prospect_id: "d1", task_id: "t2" }, { prospect_id: "d1", task_id: "t3" }];
    const tasks = [
      { id: "t1", title: "a", status: "Completed", created_at: "2026-12-01T00:00:00Z" },
      { id: "t2", title: "b", status: "Cancelled", created_at: "2026-12-01T00:00:00Z" },
      { id: "t3", title: "c", status: "In Progress", created_at: "2026-12-01T00:00:00Z" },
    ];
    const { db } = fake({ links, tasks });
    const r = await accountDetail(db, "a1");
    const done = Object.fromEntries(r!.timeline.filter((i) => i.kind === "task").map((i) => [(i as { title: string }).title, (i as { done: boolean }).done]));
    expect(done).toEqual({ a: true, b: true, c: false });
  });
});

describe("account timeline · many calls (2026-12-10)", () => {
  it("450 calls on one account: no request over 100 ids, and the timeline is the newest 300 (its own cap)", async () => {
    const sizes: Array<[string, number]> = [];
    const calls = Array.from({ length: 450 }, (_, i) => ({ prospect_id: "d1", session_id: `s${i}` }));
    const sessions = calls.map((c, i) => ({ id: c.session_id, client_label: null, context: "phone", started_at: new Date(Date.UTC(2026, 10, 1) + i * 60_000).toISOString() }));
    const data: Record<string, unknown> = {
      accounts_current: { id: "a1", name: "Acme", created_at: "2026-11-01T00:00:00Z" },
      remote_prospects_current: [{ id: "d1", rep_id: "r1" }],
      contacts_current: [],
      remote_prospect_calls: calls,
      remote_prospect_events_now: [],
      remote_prospect_tasks: [],
      tasks: [],
      deal_activities: [],
    };
    const from = (table: string) => {
      let asked: Set<unknown> | null = null;
      const q: Record<string, unknown> = {};
      for (const m of ["select", "eq", "order", "limit", "is", "range"]) q[m] = () => q;
      q.in = (c: string, v: unknown[]) => {
        if (c === "id") {
          asked = new Set(v);
          sizes.push([table, v.length]);
        }
        return q;
      };
      q.maybeSingle = async () => ({ data: data[table], error: null });
      q.then = (r: (v: unknown) => unknown) =>
        r({ data: table === "coaching_sessions" ? sessions.filter((s) => !asked || asked.has(s.id)) : data[table], error: null });
      return q;
    };
    const r = await accountDetail({ from } as never, "a1");
    const sessionSizes = sizes.filter(([t]) => t === "coaching_sessions").map(([, n]) => n);
    expect(Math.max(...sessionSizes)).toBeLessThanOrEqual(100);
    const shown = r!.timeline.filter((i) => i.kind === "call");
    expect(shown).toHaveLength(300);
    expect(shown[0]).toMatchObject({ sessionId: "s449" });
  });
});
