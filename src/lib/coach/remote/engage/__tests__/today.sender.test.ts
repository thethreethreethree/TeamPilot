import { describe, it, expect, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { listEngage } from "../today";

/** F24.3: Today fills {my_name} / {my_manager} with the enrolment's rep and that rep's manager. */
function db(tables: Record<string, unknown[]>, failing: string[] = []) {
  return {
    from: (table: string) => {
      // 0555: the Today screens read the running enrolments; this fake holds them under the table name.
      table = table === "engage_enrolments_open" ? "engage_enrolments" : table;
      const q: Record<string, unknown> = {};
      for (const m of ["select", "order", "eq", "in"]) q[m] = () => q;
      const res = () => (failing.includes(table) ? { data: null, error: { message: "denied" } } : { data: tables[table] ?? [], error: null });
      q.range = async (f: number) => (f > 0 ? { data: [], error: null } : res());
      q.then = (r: (v: unknown) => unknown) => r(res());
      return q;
    },
  } as never;
}
const base = {
  engage_enrolments: [{ id: "e1", flow_id: "f1", prospect_id: "d1", contact_id: "c1", rep_id: "rep", created_at: "2026-12-01T10:00:00Z" }],
  engage_flows: [{ id: "f1", name: "Intro", steps: [{ kind: "email", delay: { amount: 0, unit: "business_days" }, title: "Hi {first_name}", body: "Best, {my_name} (cc {my_manager})" }] }],
  remote_prospects_current: [{ id: "d1", name: "Acme deal", account_id: null }],
  contacts_current: [{ id: "c1", name: "Dana Smith", title: null, account_id: null, email: null, phone: null }],
  engage_activities: [],
  profiles: [
    { id: "rep", full_name: "Rae Cole", manager_id: "mgr" },
    { id: "mgr", full_name: "Mo Lee", manager_id: null },
  ],
};

describe("Engage Today — sender placeholders (F24.3)", () => {
  it("allowed: the rep's name and their manager's fill the step", async () => {
    const [item] = await listEngage(db(base));
    expect(item!.step!.text).toBe("Best, Rae Cole (cc Mo Lee)");
    expect(item!.step!.subject).toBe("Hi Dana");
  });
  it("refused to guess: a rep with no manager, or a failed people read, leaves the gap visible — the day still loads", async () => {
    const noMgr = await listEngage(db({ ...base, profiles: [{ id: "rep", full_name: "Rae Cole", manager_id: null }] }));
    expect(noMgr[0]!.step!.text).toBe("Best, Rae Cole (cc [my_manager])");
    const failed = await listEngage(db(base, ["profiles"]));
    expect(failed[0]!.step!.text).toBe("Best, [my_name] (cc [my_manager])");
  });
});
