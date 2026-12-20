import { describe, it, expect, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { listEngage } from "../today";

/** 0457 (R13 "Move whole deal"): a moved deal's flow steps are worked by the deal's current rep, not the enrolling one. */
function db(tables: Record<string, unknown[]>) {
  return {
    from: (table: string) => {
      // 0555: the Today screens read the running enrolments; this fake holds them under the table name.
      table = table === "engage_enrolments_open" ? "engage_enrolments" : table;
      const q: Record<string, unknown> = {};
      for (const m of ["select", "order", "eq", "in"]) q[m] = () => q;
      const res = () => ({ data: tables[table] ?? [], error: null });
      q.range = async (f: number) => (f > 0 ? { data: [], error: null } : res());
      q.then = (r: (v: unknown) => unknown) => r(res());
      return q;
    },
  } as never;
}
const base = (dealRep: string | undefined) => ({
  engage_enrolments: [
    { id: "e1", flow_id: "f1", prospect_id: "d1", contact_id: "c1", rep_id: "old", created_at: "2026-12-01T10:00:00Z" },
    { id: "e2", flow_id: "f1", prospect_id: "d2", contact_id: "c1", rep_id: "old", created_at: "2026-12-01T10:00:00Z" },
  ],
  engage_flows: [{ id: "f1", name: "Intro", steps: [{ kind: "email", delay: { amount: 0, unit: "business_days" }, title: "Hi", body: "Best, {my_name} (cc {my_manager})" }] }],
  remote_prospects_current: [
    { id: "d1", name: "Moved deal", account_id: null, ...(dealRep ? { rep_id: dealRep } : {}) },
    { id: "d2", name: "Kept deal", account_id: null, rep_id: "old" },
  ],
  contacts_current: [{ id: "c1", name: "Dana", title: null, account_id: null, email: null, phone: null }],
  engage_activities: [],
  profiles: [
    { id: "old", full_name: "Olive", manager_id: "m1" },
    { id: "new", full_name: "Nia", manager_id: "m2" },
    { id: "m1", full_name: "Max", manager_id: null },
    { id: "m2", full_name: "Mia", manager_id: null },
  ],
});

describe("Engage Today — a moved deal (0457)", () => {
  it("the new rep's day lists the moved deal's step, signed with their name and their manager", async () => {
    const items = await listEngage(db(base("new")), { repId: "new" });
    expect(items.map((i) => i.enrolmentId)).toEqual(["e1"]);
    expect(items[0]!.repId).toBe("new");
    expect(items[0]!.step!.text).toBe("Best, Nia (cc Mia)");
  });
  it("the old rep's day keeps only the deal they still hold", async () => {
    expect((await listEngage(db(base("new")), { repId: "old" })).map((i) => i.enrolmentId)).toEqual(["e2"]);
  });
  it("a deal not moved (or not readable) stays with the enrolling rep", async () => {
    const items = await listEngage(db(base(undefined)), { repId: "old" });
    expect(items.map((i) => i.enrolmentId)).toEqual(["e1", "e2"]);
    expect(items[0]!.step!.text).toBe("Best, Olive (cc Max)");
  });
  it("no rep asked: everything visible, each under who works it now", async () => {
    expect((await listEngage(db(base("new")))).map((i) => [i.enrolmentId, i.repId])).toEqual([["e1", "new"], ["e2", "old"]]);
  });
});
