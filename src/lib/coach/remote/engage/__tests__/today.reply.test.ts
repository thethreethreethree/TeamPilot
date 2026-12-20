import { describe, it, expect, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { listEngage } from "../today";

/** E34: a reply/meeting logged on the deal after the enrolment's last action is flagged on the step — never acted on. */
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
const steps = [0, 1].map(() => ({ kind: "email", delay: { amount: 0, unit: "hours" }, title: "Hi", body: "" }));
const base = (lastReply: string | null, acts: unknown[] = []) => ({
  engage_enrolments: [{ id: "e1", flow_id: "f1", prospect_id: "d1", contact_id: "c1", rep_id: "rep", created_at: "2026-12-01T10:00:00Z" }],
  engage_flows: [{ id: "f1", name: "Intro", steps }],
  remote_prospects_current: [{ id: "d1", name: "Acme", account_id: null, last_reply_at: lastReply }],
  contacts_current: [{ id: "c1", name: "Dana", title: null, account_id: null, email: null, phone: null }],
  engage_activities: acts,
  profiles: [],
});
const done = (at: string, id = 1) => ({ id, enrolment_id: "e1", step_index: 0, action: "complete_step", created_at: at, snooze_until: null });

describe("Engage Today — reply logged on the deal (E34)", () => {
  it("allowed: a reply after the last action is flagged with its time", async () => {
    const [item] = await listEngage(db(base("2026-12-03T09:00:00Z", [done("2026-12-02T09:00:00Z")])));
    expect(item!.replyLoggedAt).toBe("2026-12-03T09:00:00Z");
    expect(item!.state).toBe("active");
  });
  it("refused: a reply before the last action, no reply, or a finished flow — nothing flagged", async () => {
    expect((await listEngage(db(base("2026-12-02T08:00:00Z", [done("2026-12-02T09:00:00Z")]))))[0]!.replyLoggedAt).toBeNull();
    expect((await listEngage(db(base("2026-11-30T08:00:00Z"))))[0]!.replyLoggedAt).toBeNull();
    expect((await listEngage(db(base(null))))[0]!.replyLoggedAt).toBeNull();
    const finished = base("2026-12-05T09:00:00Z", [done("2026-12-02T09:00:00Z", 1), { ...done("2026-12-03T09:00:00Z", 2), step_index: 1 }]);
    expect((await listEngage(db(finished)))[0]!.replyLoggedAt).toBeNull();
  });
});
