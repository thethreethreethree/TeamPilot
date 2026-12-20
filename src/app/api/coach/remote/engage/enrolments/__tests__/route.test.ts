import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * /api/coach/remote/engage/enrolments (0377; plan E1). Pinned: an opt-out anywhere blocks enrolment; a call step needs
 * an outcome, and "Meeting booked" finishes the enrolment; an action that doesn't apply where the replay stands is 409.
 */
const st = vi.hoisted(() => ({
  deal: { id: "d1", rep_id: "rep-1", company_id: "co1" } as unknown,
  theirEnrolments: [] as unknown[],
  optOuts: 0,
  enrolment: { id: "e1", company_id: "co1", flow_id: "f1", prospect_id: "d1", created_at: "2026-11-24T10:00:00Z" } as unknown,
  steps: [{ kind: "call", delay: { amount: 0, unit: "business_days" }, title: "Call" }, { kind: "email", delay: { amount: 1, unit: "business_days" }, title: "Mail" }] as unknown,
  acts: [] as unknown[],
  inserts: [] as Array<{ table: string; row: Record<string, unknown> }>,
  link: { role: "champion" } as unknown,
  linkErr: false,
  template: { template_id: "t", kind: "template" } as unknown,
  tplErr: false,
  insertErrs: [] as unknown[],
}));
vi.mock("server-only", () => ({}));
// 0472: the call-outcome agents run after the answer — collected here, and the runner is a spy.
const hooks = vi.hoisted(() => ({ afters: [] as Array<() => unknown>, run: vi.fn(async () => {}) }));
vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), after: (f: () => unknown) => hooks.afters.push(f) }));
vi.mock("@/lib/coach/remote/engage/agents", async (orig) => ({ ...(await orig<typeof import("@/lib/coach/remote/engage/agents")>()), runAgentsForCallOutcome: hooks.run }));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => ({ userId: "rep-1", companyId: "co1" })) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/coach/remote/engage/today", () => ({ listEngage: vi.fn(async () => []), EngageReadError: class extends Error {} }));
const q = (table: string) => {
  const b: Record<string, unknown> = {};
  for (const m of ["select", "eq", "in", "order", "limit", "range"]) b[m] = () => b;
  b.maybeSingle = async () => table === "email_templates" ? (st.tplErr ? { data: null, error: { message: "x" } } : { data: st.template, error: null }) : table === "deal_contacts_current" ? (st.linkErr ? { data: null, error: { message: "x" } } : { data: st.link, error: null }) : ({ data: table === "remote_prospects_current" ? st.deal : table === "engage_enrolments" ? st.enrolment : table === "engage_flows" ? { steps: st.steps } : null, error: null });
  b.then = (r: (v: unknown) => unknown) => r(table === "engage_enrolments" ? { data: st.theirEnrolments, error: null } : table === "engage_activities" ? { data: st.acts, error: null, count: st.optOuts } : { data: [], error: null });
  b.insert = (row: Record<string, unknown>) => {
    st.inserts.push({ table, row });
    const err = st.insertErrs.shift() ?? null;
    const res = err ? { data: null, error: err } : { data: { id: "new" }, error: null };
    return Object.assign(Promise.resolve({ error: null }), { select: () => ({ single: async () => res }) });
  };
  return b;
};
vi.mock("@/lib/api/callerScopedDb", () => ({ callerScopedDb: () => ({ from: q }) }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ from: q }) }));
import { NextRequest } from "next/server";
import { GET, POST } from "../route";
import { listEngage } from "@/lib/coach/remote/engage/today";
const U = "11111111-1111-4111-8111-111111111111";
const post = (b: unknown) => POST(new NextRequest("http://x/api", { method: "POST", body: JSON.stringify(b) }));
beforeEach(() => {
  st.theirEnrolments = [];
  st.optOuts = 0;
  st.acts = [];
  st.inserts = [];
  st.link = { role: "champion" };
  st.linkErr = false;
  st.template = { template_id: "t", kind: "template" };
  st.tplErr = false;
  st.insertErrs = [];
  hooks.afters = [];
  hooks.run.mockClear();
});

describe("engage enrolments", () => {
  it("0472: a call step logged with an outcome runs the call-outcome agents after the answer, keyed by the dial", async () => {
    expect((await post({ action: "step", enrolmentId: U, kind: "complete_step", outcome: "follow_up" })).status).toBe(200);
    expect(hooks.run).not.toHaveBeenCalled();
    for (const f of hooks.afters.splice(0)) await f();
    expect(hooks.run).toHaveBeenCalledWith(expect.anything(), { companyId: "co1", prospectId: "d1", outcome: "follow_up", fireKey: "outcome:a:new", at: expect.any(Number) });
  });
  it("0472: a step without a call outcome runs no agents", async () => {
    st.steps = [{ kind: "email", delay: { amount: 0, unit: "business_days" }, title: "Mail" }];
    expect((await post({ action: "step", enrolmentId: U, kind: "complete_step", outcome: "sold" })).status).toBe(200);
    expect(hooks.afters).toEqual([]);
    st.steps = [{ kind: "call", delay: { amount: 0, unit: "business_days" }, title: "Call" }, { kind: "email", delay: { amount: 1, unit: "business_days" }, title: "Mail" }];
  });
  it("an outcome sent with an email step is not stored, so it can't count toward the connect rate (review 2026-12-14)", async () => {
    st.steps = [{ kind: "email", delay: { amount: 0, unit: "business_days" }, title: "Mail" }];
    expect((await post({ action: "step", enrolmentId: U, kind: "complete_step", outcome: "follow_up" })).status).toBe(200);
    expect(st.inserts.at(-1)?.row.outcome).toBeNull();
    st.steps = [{ kind: "call", delay: { amount: 0, unit: "business_days" }, title: "Call" }, { kind: "email", delay: { amount: 1, unit: "business_days" }, title: "Mail" }];
  });
  it("0553: a done email step keeps the template it was written from", async () => {
    st.steps = [{ kind: "email", delay: { amount: 0, unit: "business_days" }, title: "Mail" }];
    expect((await post({ action: "step", enrolmentId: U, kind: "complete_step", templateId: U })).status).toBe(200);
    expect(st.inserts.at(-1)?.row).toMatchObject({ action: "complete_step", template_id: U });
    st.steps = [{ kind: "call", delay: { amount: 0, unit: "business_days" }, title: "Call" }, { kind: "email", delay: { amount: 1, unit: "business_days" }, title: "Mail" }];
  });
  it("0553: a template is refused on a call step, a skip, a snippet or one the caller can't see; a failed check is a 500", async () => {
    expect((await post({ action: "step", enrolmentId: U, kind: "complete_step", outcome: "follow_up", templateId: U })).status).toBe(400);
    st.steps = [{ kind: "email", delay: { amount: 0, unit: "business_days" }, title: "Mail" }];
    expect((await post({ action: "step", enrolmentId: U, kind: "skip_step", templateId: U })).status).toBe(400);
    st.template = { template_id: "t", kind: "snippet" };
    expect((await post({ action: "step", enrolmentId: U, kind: "complete_step", templateId: U })).status).toBe(400);
    st.template = null;
    expect((await post({ action: "step", enrolmentId: U, kind: "complete_step", templateId: U })).status).toBe(400);
    st.tplErr = true;
    expect((await post({ action: "step", enrolmentId: U, kind: "complete_step", templateId: U })).status).toBe(500);
    expect(st.inserts).toEqual([]);
    st.steps = [{ kind: "call", delay: { amount: 0, unit: "business_days" }, title: "Call" }, { kind: "email", delay: { amount: 1, unit: "business_days" }, title: "Mail" }];
  });
  it("0556: a second finish of the same step (double click) is 409 'already recorded', and runs no call-outcome agents", async () => {
    st.insertErrs = [{ code: "23505", message: "duplicate key value violates unique constraint \"engage_activities_step_once\"" }];
    const res = await post({ action: "step", enrolmentId: U, kind: "complete_step", outcome: "left_voicemail" });
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "That step was already recorded.", already: true });
    expect(hooks.afters).toEqual([]);
  });
  it("0553: before the column exists the step is still saved, without the template; another insert error is a 500", async () => {
    st.steps = [{ kind: "email", delay: { amount: 0, unit: "business_days" }, title: "Mail" }];
    st.insertErrs = [{ code: "42703", message: 'column "template_id" of relation "engage_activities" does not exist' }];
    expect((await post({ action: "step", enrolmentId: U, kind: "complete_step", templateId: U })).status).toBe(200);
    expect(st.inserts.length).toBe(2);
    expect(st.inserts[1]?.row.template_id).toBeUndefined();
    st.inserts = [];
    st.insertErrs = [{ code: "23514", message: "check" }];
    expect((await post({ action: "step", enrolmentId: U, kind: "complete_step", templateId: U })).status).toBe(500);
    expect(st.inserts.length).toBe(1);
    st.steps = [{ kind: "call", delay: { amount: 0, unit: "business_days" }, title: "Call" }, { kind: "email", delay: { amount: 1, unit: "business_days" }, title: "Mail" }];
  });
  it("enrols the deal's contact with the deal's rep", async () => {
    expect((await post({ action: "enrol", flowId: U, prospectId: U, contactId: U })).status).toBe(200);
    expect(st.inserts[0]).toMatchObject({ table: "engage_enrolments", row: { rep_id: "rep-1", created_by: "rep-1", company_id: "co1" } });
  });
  it("an opt-out on any of their enrolments blocks it (409), nothing written", async () => {
    st.theirEnrolments = [{ id: "old", contact_id: U }];
    st.acts = [{ enrolment_id: "old" }];
    expect((await post({ action: "enrol", flowId: U, prospectId: U, contactId: U })).status).toBe(409);
    expect(st.inserts).toEqual([]);
  });
  it("E38: only someone on the deal now — taken off or never on is 409, a failed read 500, nothing written", async () => {
    st.link = { role: "removed" };
    expect((await post({ action: "enrol", flowId: U, prospectId: U, contactId: U })).status).toBe(409);
    st.link = null;
    expect((await post({ action: "enrol", flowId: U, prospectId: U, contactId: U })).status).toBe(409);
    st.link = { role: "champion" }; st.linkErr = true;
    expect((await post({ action: "enrol", flowId: U, prospectId: U, contactId: U })).status).toBe(500);
    expect(st.inserts).toEqual([]);
  });
  it("earlier enrolments without an opt-out don't block it", async () => {
    st.theirEnrolments = [{ id: "old", contact_id: U }];
    expect((await post({ action: "enrol", flowId: U, prospectId: U, contactId: U })).status).toBe(200);
  });
  it("a call step needs an outcome; 'Meeting booked' is stored as the enrolment's end", async () => {
    expect((await post({ action: "step", enrolmentId: U, kind: "complete_step" })).status).toBe(400);
    expect((await post({ action: "step", enrolmentId: U, kind: "complete_step", outcome: "meeting_booked" })).status).toBe(200);
    expect(st.inserts[0]).toMatchObject({ table: "engage_activities", row: { action: "meeting_booked", outcome: "meeting_booked", step_index: 0 } });
  });
  it("an action that doesn't apply where the replay stands is 409", async () => {
    expect((await post({ action: "step", enrolmentId: U, kind: "resume" })).status).toBe(409);
    st.acts = [{ step_index: 0, action: "replied", created_at: "2026-11-25T10:00:00Z" }];
    expect((await post({ action: "step", enrolmentId: U, kind: "pause" })).status).toBe(409);
  });
  it("a snooze is stored with its end time; it needs a length and only a snooze has one (0425)", async () => {
    const before = Date.now();
    expect((await post({ action: "step", enrolmentId: U, kind: "snooze", days: 3 })).status).toBe(200);
    const row = st.inserts[0]!.row;
    expect(row).toMatchObject({ action: "snooze", step_index: 0, note: null });
    const until = Date.parse(String(row.snooze_until));
    expect(until).toBeGreaterThanOrEqual(before + 3 * 86_400_000);
    expect(until).toBeLessThan(before + 3 * 86_400_000 + 60_000);
    expect((await post({ action: "step", enrolmentId: U, kind: "snooze" })).status).toBe(400);
    expect((await post({ action: "step", enrolmentId: U, kind: "snooze", days: 30 })).status).toBe(400);
    expect((await post({ action: "step", enrolmentId: U, kind: "skip_step", days: 1 })).status).toBe(400);
    expect(st.inserts).toHaveLength(1);
  });
  it("after 500 pauses, resumes and snoozes the flow refuses another, but a step can still be finished (review 2026-12-20)", async () => {
    // 250 pause/resume pairs leave the enrolment active, with 500 toggles on record.
    st.acts = Array.from({ length: 500 }, (_, i) => ({ step_index: 0, action: i % 2 === 0 ? "pause" : "resume", created_at: "2026-11-24T11:00:00Z" }));
    const r = await post({ action: "step", enrolmentId: U, kind: "snooze", days: 1 });
    expect(r.status).toBe(409);
    expect((await r.json()).error).toContain("too many times");
    expect((await post({ action: "step", enrolmentId: U, kind: "pause" })).status).toBe(409);
    expect(st.inserts).toEqual([]);
    expect((await post({ action: "step", enrolmentId: U, kind: "skip_step" })).status).toBe(200);
    st.acts = st.acts.slice(0, 498);
    st.inserts = [];
    expect((await post({ action: "step", enrolmentId: U, kind: "snooze", days: 1 })).status).toBe(200);
  });
  it("a paused enrolment can't be snoozed (409)", async () => {
    st.acts = [{ step_index: 0, action: "pause", created_at: "2026-11-24T11:00:00Z" }];
    expect((await post({ action: "step", enrolmentId: U, kind: "snooze", days: 1 })).status).toBe(409);
    expect(st.inserts).toEqual([]);
  });
});


// C-ENG-44: one person's flows for their contact page.
describe("GET ?contactId=", () => {
  const C = "11111111-1111-4111-8111-111111111111";
  it("passes the contact through and drops the rep filter, as prospectId does", async () => {
    const res = await GET(new NextRequest(`https://x.test/api/coach/remote/engage/enrolments?contactId=${C}`));
    expect(res.status).toBe(200);
    const opts = (listEngage as unknown as ReturnType<typeof vi.fn>).mock.calls.at(-1)![1] as { contactId?: string; repId?: string };
    expect(opts.contactId).toBe(C);
    expect(opts.repId).toBeUndefined();
  });
  it("refuses a malformed contact id before reading", async () => {
    (listEngage as unknown as ReturnType<typeof vi.fn>).mockClear();
    expect((await GET(new NextRequest("https://x.test/api/coach/remote/engage/enrolments?contactId=nope"))).status).toBe(400);
    expect(listEngage).not.toHaveBeenCalled();
  });
});
