import { describe, it, expect, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { listEngage } from "../today";
import { checkSteps, FlowError, type Step } from "../flows";

/** F24.3 preset recipients: an email step can CC/BCC the sending rep's manager, looked up only when the step is due. */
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
const email = (copy?: Step["copy"]): Step => ({ kind: "email", delay: { amount: 0, unit: "business_days" }, title: "Hi", body: "Hello", ...(copy ? { copy } : {}) });
const base = (steps: Step[]) => ({
  engage_enrolments: [{ id: "e1", flow_id: "f1", prospect_id: "d1", contact_id: "c1", rep_id: "rep", created_at: "2026-12-01T10:00:00Z" }],
  engage_flows: [{ id: "f1", name: "Intro", steps }],
  remote_prospects_current: [{ id: "d1", name: "Acme deal", account_id: null }],
  contacts_current: [{ id: "c1", name: "Dana Smith", title: null, account_id: null, email: "dana@example.com", phone: null }],
  engage_activities: [],
  profiles: [{ id: "rep", full_name: "Rae Cole", manager_id: "mgr" }, { id: "mgr", full_name: "Mo Lee", manager_id: null }],
});

describe("Engage Today — copy the manager (F24.3)", () => {
  it("allowed: a CC step carries the rep's manager's email, looked up for that manager only", async () => {
    const lookup = vi.fn(async (ids: string[]) => new Map(ids.map((id) => [id, `${id}@example.com`])));
    const [item] = await listEngage(db(base([email("cc_manager")])), { managerEmails: lookup });
    expect(item!.copy).toEqual({ how: "cc", email: "mgr@example.com", failed: false });
    expect(lookup).toHaveBeenCalledWith(["mgr"]);
    const [b] = await listEngage(db(base([email("bcc_manager")])), { managerEmails: lookup });
    expect(b!.copy!.how).toBe("bcc");
  });
  it("no lookup at all when no due step copies anyone", async () => {
    const lookup = vi.fn(async () => new Map<string, string>());
    const [item] = await listEngage(db(base([email()])), { managerEmails: lookup });
    expect(item!.copy).toBeNull();
    expect(lookup).not.toHaveBeenCalled();
  });
  it("refused to pretend: no manager → no email, not failed; a failed lookup or people read → failed", async () => {
    const lookup = vi.fn(async () => new Map<string, string>());
    const noMgr = await listEngage(db({ ...base([email("cc_manager")]), profiles: [{ id: "rep", full_name: "Rae", manager_id: null }] }), { managerEmails: lookup });
    expect(noMgr[0]!.copy).toEqual({ how: "cc", email: null, failed: false });
    const lookupFailed = await listEngage(db(base([email("cc_manager")])), { managerEmails: async () => "failed" as const });
    expect(lookupFailed[0]!.copy).toEqual({ how: "cc", email: null, failed: true });
    const noLookup = await listEngage(db(base([email("cc_manager")])));
    expect(noLookup[0]!.copy!.failed).toBe(true);
    const peopleFailed = await listEngage(db(base([email("cc_manager")]), ["profiles"]), { managerEmails: lookup });
    expect(peopleFailed[0]!.copy).toEqual({ how: "cc", email: null, failed: true });
  });
});

describe("checkSteps — copy is for email steps only", () => {
  it("allowed: an email step with cc_manager or bcc_manager", () => {
    expect(checkSteps([email("cc_manager"), email("bcc_manager"), email()])).toHaveLength(3);
  });
  it("refused: copy on a call step, or an unknown value", () => {
    expect(() => checkSteps([{ kind: "call", delay: { amount: 0, unit: "hours" }, title: "Call", copy: "cc_manager" }])).toThrow(FlowError);
    expect(() => checkSteps([{ ...email(), copy: "cc_everyone" as never }])).toThrow(FlowError);
  });
});
