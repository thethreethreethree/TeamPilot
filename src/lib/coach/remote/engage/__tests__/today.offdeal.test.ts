import { describe, it, expect, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { EngageReadError, listEngage } from "../today";

/** E37: a contact taken off their deal while in a flow is flagged on the step (the rep decides) — never acted on. */
function db(tables: Record<string, unknown[]>, failing?: string) {
  return {
    from: (table: string) => {
      const q: Record<string, unknown> = {};
      for (const m of ["select", "order", "eq", "in"]) q[m] = () => q;
      const res = () => (table === failing ? { data: null, error: { message: "x" } } : { data: tables[table] ?? [], error: null });
      q.range = async (f: number) => (f > 0 ? { data: [], error: null } : res());
      q.then = (r: (v: unknown) => unknown) => r(res());
      return q;
    },
  } as never;
}
const steps = [0, 1].map(() => ({ kind: "email", delay: { amount: 0, unit: "hours" }, title: "Hi", body: "" }));
const base = (links: unknown[], acts: unknown[] = []) => ({
  engage_enrolments: [{ id: "e1", flow_id: "f1", prospect_id: "d1", contact_id: "c1", rep_id: "rep", created_at: "2026-12-01T10:00:00Z" }],
  engage_flows: [{ id: "f1", name: "Intro", steps }],
  remote_prospects_current: [{ id: "d1", name: "Acme", account_id: null, last_reply_at: null }],
  contacts_current: [{ id: "c1", name: "Dana", title: null, account_id: null, email: null, phone: null }],
  deal_contacts_current: links,
  engage_activities: acts,
  profiles: [],
});
const link = (role: string, contact = "c1", deal = "d1") => ({ prospect_id: deal, contact_id: contact, role, created_at: "2026-12-04T09:00:00Z" });

describe("Engage Today — contact taken off the deal (E37)", () => {
  it("allowed: the latest link says removed → flagged with when, and the flow is still active", async () => {
    const [item] = await listEngage(db(base([link("removed")])));
    expect(item!.offDealAt).toBe("2026-12-04T09:00:00Z");
    expect(item!.state).toBe("active");
  });
  it("refused: on the deal, never linked, another contact or deal removed, or the flow ended — nothing flagged", async () => {
    for (const role of ["decision_maker", "champion", "user", "other"]) expect((await listEngage(db(base([link(role)]))))[0]!.offDealAt).toBeNull();
    expect((await listEngage(db(base([]))))[0]!.offDealAt).toBeNull();
    expect((await listEngage(db(base([link("removed", "c2"), link("removed", "c1", "d2")]))))[0]!.offDealAt).toBeNull();
    const ended = base([link("removed")], [{ id: 1, enrolment_id: "e1", step_index: 0, action: "remove", created_at: "2026-12-05T09:00:00Z", snooze_until: null }]);
    expect((await listEngage(db(ended)))[0]!.offDealAt).toBeNull();
  });
  it("a failed read is said, never 'still on the deal'", async () => {
    await expect(listEngage(db(base([link("removed")]), "deal_contacts_current"))).rejects.toBeInstanceOf(EngageReadError);
  });
});
