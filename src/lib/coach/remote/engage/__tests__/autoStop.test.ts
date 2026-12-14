import { describe, it, expect, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { replyAnswersEnrolment, stopFlowsOnReply, stopsFlow } from "../autoStop";

/** Auto-stop on reply (0478; C-ENG-06): a reply from the named contact ends their running flows on the deal as "replied". */
const steps = [
  { kind: "email", delay: { amount: 0, unit: "business_days" }, title: "Intro", subject: "Hi", text: "x" },
  { kind: "call", delay: { amount: 2, unit: "business_days" }, title: "Call", subject: "Call", text: "" },
];
function fakeAdmin(o: { enrolments: unknown[]; acts?: Record<string, unknown[]>; failOn?: string; insertError?: { message: string } | null }) {
  const inserts: Array<Record<string, unknown>> = [];
  const eqs: Array<[string, string, unknown]> = [];
  const admin = {
    from: (table: string) => {
      let enrolment = "";
      const q: Record<string, unknown> = {};
      for (const m of ["select", "order", "limit", "range"]) q[m] = () => q;
      q.eq = (k: string, v: unknown) => (eqs.push([table, k, v]), k === "enrolment_id" && (enrolment = String(v)), q);
      q.maybeSingle = async () => (o.failOn === table ? { data: null, error: { message: "boom" } } : { data: { steps }, error: null });
      q.then = (res: (v: unknown) => unknown) =>
        res(o.failOn === table ? { data: null, error: { message: "boom" } } : { data: table === "engage_enrolments" ? o.enrolments : o.acts?.[enrolment] ?? [], error: null });
      q.insert = async (row: Record<string, unknown>) => (inserts.push(row), { error: o.insertError ?? null });
      return q;
    },
  };
  return { admin: admin as never, inserts, eqs };
}
const A = { companyId: "co1", dealId: "d1", contactId: "k1", replyAt: "2026-12-10T10:00:00Z", actorId: "admin", source: "HubSpot" };

describe("auto-stop on reply", () => {
  it("only received emails and messages stop a flow", () => {
    expect(stopsFlow("email_received")).toBe(true);
    expect(stopsFlow("message_received")).toBe(true);
    expect(stopsFlow("email_sent")).toBe(false);
    expect(stopsFlow("meeting_held")).toBe(false);
  });
  it("only a reply after the person was put in the flow answers it", () => {
    expect(replyAnswersEnrolment("2026-12-10T10:00:00Z", "2026-12-01T00:00:00Z")).toBe(true);
    expect(replyAnswersEnrolment("2026-11-30T10:00:00Z", "2026-12-01T00:00:00Z")).toBe(false);
  });
  it("ends each running flow for that contact on that deal as replied; skips ended and older ones; pinned to the company", async () => {
    const f = fakeAdmin({
      enrolments: [
        { id: "e1", flow_id: "f1", created_at: "2026-12-01T00:00:00Z" },
        { id: "e2", flow_id: "f1", created_at: "2026-12-02T00:00:00Z" },
        { id: "e3", flow_id: "f1", created_at: "2026-12-11T00:00:00Z" },
      ],
      acts: { e2: [{ step_index: 0, action: "remove", created_at: "2026-12-03T00:00:00Z" }] },
    });
    expect(await stopFlowsOnReply(f.admin, A)).toBe(1);
    expect(f.inserts).toEqual([{ company_id: "co1", enrolment_id: "e1", step_index: 0, action: "replied", outcome: null, note: "Reply logged by HubSpot", actor_id: "admin" }]);
    expect(f.eqs).toContainEqual(["engage_enrolments", "company_id", "co1"]);
    expect(f.eqs).toContainEqual(["engage_enrolments", "prospect_id", "d1"]);
    expect(f.eqs).toContainEqual(["engage_enrolments", "contact_id", "k1"]);
  });
  it("a paused flow is stopped too (a reply ends it, as the rep's own They replied)", async () => {
    const f = fakeAdmin({ enrolments: [{ id: "e1", flow_id: "f1", created_at: "2026-12-01T00:00:00Z" }], acts: { e1: [{ step_index: 0, action: "pause", created_at: "2026-12-02T00:00:00Z" }] } });
    expect(await stopFlowsOnReply(f.admin, A)).toBe(1);
  });
  it("a failed read or write never throws: null", async () => {
    expect(await stopFlowsOnReply(fakeAdmin({ enrolments: [], failOn: "engage_enrolments" }).admin, A)).toBeNull();
    expect(await stopFlowsOnReply(fakeAdmin({ enrolments: [{ id: "e1", flow_id: "f1", created_at: "2026-12-01T00:00:00Z" }], insertError: { message: "x" } }).admin, A)).toBeNull();
  });
});
