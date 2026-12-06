import { describe, it, expect } from "vitest";
import { AccountReadError, accountDetail } from "../accounts";

/**
 * The account timeline with activities logged from other tools (0438, Gong F4.7). Pinned: each one lands on the
 * timeline at the time it happened, with its deal, kind and tool, in order with calls; only this account's deals are
 * asked for; a failed read of them throws — never a timeline quietly missing them.
 */
const fake = (opts: { actsFail?: boolean; acts?: unknown[] } = {}) => {
  const ins: Array<[string, string, unknown]> = [];
  const data: Record<string, unknown> = {
    accounts_current: { id: "a1", name: "Acme", created_at: "2026-11-01T00:00:00Z" },
    remote_prospects_current: [{ id: "d1", rep_id: "r1" }, { id: "d2", rep_id: "r1" }],
    contacts_current: [],
    remote_prospect_calls: [{ prospect_id: "d1", session_id: "s1" }],
    remote_prospect_events: [],
    remote_prospect_tasks: [],
    coaching_sessions: [{ id: "s1", client_label: null, context: "phone", started_at: "2026-12-02T10:00:00Z" }],
    deal_activities: opts.acts ?? [
      { prospect_id: "d2", kind: "email_received", occurred_at: "2026-12-03T09:00:00Z", source: "HubSpot" },
      { prospect_id: "d1", kind: "meeting_held", occurred_at: "2026-12-01T15:00:00Z", source: "Calendar" },
    ],
  };
  const from = (table: string) => {
    const q: Record<string, unknown> = {};
    for (const m of ["select", "eq", "order", "limit", "is"]) q[m] = () => q;
    q.in = (c: string, v: unknown) => (ins.push([table, c, v]), q);
    q.maybeSingle = async () => ({ data: data[table], error: null });
    q.then = (r: (v: unknown) => unknown) => r(table === "deal_activities" && opts.actsFail ? { data: null, error: { message: "boom" } } : { data: data[table], error: null });
    return q;
  };
  return { db: { from } as never, ins };
};

describe("account timeline · activities", () => {
  it("puts each logged activity on the timeline by when it happened, with its deal and tool", async () => {
    const { db, ins } = fake();
    const r = await accountDetail(db, "a1");
    expect(r!.timeline.map((i) => i.kind)).toEqual(["activity", "call", "activity"]);
    expect(r!.timeline[0]).toEqual({ kind: "activity", at: "2026-12-03T09:00:00Z", dealId: "d2", what: "email_received", source: "HubSpot" });
    expect(ins).toContainEqual(["deal_activities", "prospect_id", ["d1", "d2"]]);
  });
  it("a failed read of them throws", async () => {
    const { db } = fake({ actsFail: true });
    await expect(accountDetail(db, "a1")).rejects.toBeInstanceOf(AccountReadError);
  });
});
