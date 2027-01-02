import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * POST /api/coach/remote/prospects/:pid → agent triggers (0469; C-AI-19). Pinned: putting a contact on a deal runs the
 * contact agents (a removal doesn't); saving the amount or close date runs the field agents only when the value really
 * changed; a failed "before" read runs nothing.
 */
const st = vi.hoisted(() => ({
  before: { amount: 5000, close_date: "2026-12-31" } as Record<string, unknown> | null,
  beforeErr: false,
  prevId: 41 as number | null,
  prevErr: false,
  afters: [] as Array<() => unknown>,
}));
const agents = vi.hoisted(() => ({ contact: vi.fn(async () => {}), field: vi.fn(async () => {}), linked: vi.fn(async () => {}), outcome: vi.fn(async () => {}), linkErr: null as { code: string; message: string } | null }));
vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), after: (f: () => unknown) => st.afters.push(f) }));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => ({ userId: "rep-1", companyId: "co1" })) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
// The to-do path reads who it is for (the deal's rep) through the admin client.
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: vi.fn(() => ({
    from: () => {
      const q: Record<string, unknown> = {};
      for (const m of ["select", "eq", "neq"]) q[m] = () => q;
      q.maybeSingle = async () => ({ data: { full_name: "Rae Rep" }, error: null });
      return q;
    },
  })),
}));
const atRiskNow = vi.hoisted(() => vi.fn(async () => ({ acted: 0 })));
vi.mock("@/lib/coach/remote/revenue/daily", () => ({ runAtRiskAgentsNow: atRiskNow }));
vi.mock("@/lib/coach/remote/engage/agents", async (orig) => ({ ...(await orig<typeof import("@/lib/coach/remote/engage/agents")>()), runAgentsForContactAdded: agents.contact, runAgentsForFieldChanged: agents.field, runAgentsForCallLinked: agents.linked, fireCallOutcomeOnLink: agents.outcome }));
vi.mock("@/lib/api/callerScopedDb", () => ({
  callerScopedDb: () => ({
    from: (table: string) => {
      const q: Record<string, unknown> = {};
      let cols = "";
      q.select = (c: string) => ((cols = c), q);
      for (const m of ["eq", "in", "is", "neq", "order", "limit"]) q[m] = () => q;
      q.maybeSingle = async () => {
        if (table === "remote_prospect_events_now") return st.prevErr ? { data: null, error: { message: "boom" } } : { data: st.prevId === null ? null : { id: st.prevId }, error: null };
        if (table !== "remote_prospects_current") return { data: null, error: null };
        if (cols.startsWith("id, rep_id")) return { data: { id: "d1", rep_id: "rep-1", company_id: "co1" }, error: null };
        return st.beforeErr ? { data: null, error: { message: "boom" } } : { data: st.before, error: null };
      };
      q.then = (res: (v: unknown) => unknown) => res({ data: [], error: null });
      q.insert = (row: unknown) => (table === "tasks" ? q : Promise.resolve({ error: table === "remote_prospect_calls" ? agents.linkErr : null, row }));
      q.single = async () => ({ data: { id: "task-1" }, error: null });
      return q;
    },
  }),
}));
import { POST } from "../route";

const PID = "11111111-1111-4111-8111-111111111111";
const CID = "22222222-2222-4222-8222-222222222222";
const post = (b: unknown) => POST(new Request(`http://x/api/coach/remote/prospects/${PID}`, { method: "POST", body: JSON.stringify(b), headers: { "content-type": "application/json" } }) as never, { params: Promise.resolve({ pid: PID }) });
const runAfters = async () => { for (const f of st.afters.splice(0)) await f(); };
beforeEach(() => {
  st.before = { amount: 5000, close_date: "2026-12-31" };
  st.beforeErr = false;
  st.prevId = 41;
  st.prevErr = false;
  st.afters = [];
  agents.contact.mockClear();
  agents.field.mockClear();
  agents.linked.mockClear();
  agents.outcome.mockClear();
  agents.linkErr = null;
  atRiskNow.mockClear();
});

describe("deal writes run agent triggers", () => {
  it("a contact put on the deal runs the contact agents with its role; a removal doesn't", async () => {
    expect((await post({ action: "contact", contactId: CID, role: "champion" })).status).toBe(200);
    await runAfters();
    expect(agents.contact).toHaveBeenCalledWith(expect.anything(), { companyId: "co1", prospectId: PID, contactId: CID, role: "champion" });
    agents.contact.mockClear();
    expect((await post({ action: "contact", contactId: CID, role: "removed" })).status).toBe(200);
    await runAfters();
    expect(agents.contact).not.toHaveBeenCalled();
  });
  it("a changed amount runs the field agents; the same amount (numeric text) doesn't", async () => {
    await post({ action: "set", kind: "amount", value: 6000 });
    await runAfters();
    expect(agents.field).toHaveBeenCalledWith(expect.anything(), { companyId: "co1", prospectId: PID, field: "amount", fireKey: `change:${PID}:amount:41:6000` });
    agents.field.mockClear();
    st.before = { amount: "6000" };
    await post({ action: "set", kind: "amount", value: 6000 });
    await runAfters();
    expect(agents.field).not.toHaveBeenCalled();
  });
  it("a changed close date runs them; the same date doesn't; a failed before-read runs nothing", async () => {
    await post({ action: "set", kind: "close_date", value: "2027-01-15" });
    await runAfters();
    expect(agents.field).toHaveBeenCalledWith(expect.anything(), { companyId: "co1", prospectId: PID, field: "close_date", fireKey: `change:${PID}:close_date:41:2027-01-15` });
    agents.field.mockClear();
    await post({ action: "set", kind: "close_date", value: "2026-12-31" });
    await runAfters();
    expect(agents.field).not.toHaveBeenCalled();
    st.beforeErr = true;
    await post({ action: "set", kind: "close_date", value: "2027-02-01" });
    await runAfters();
    expect(agents.field).not.toHaveBeenCalled();
  });
  it("the change's fire key starts from the field's last event, so a double save shares it; a failed read leaves it off", async () => {
    st.prevId = null;
    await post({ action: "set", kind: "amount", value: 7000 });
    await runAfters();
    expect(agents.field).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ fireKey: `change:${PID}:amount:none:7000` }));
    agents.field.mockClear();
    st.prevErr = true;
    await post({ action: "set", kind: "amount", value: 7000 });
    await runAfters();
    expect(agents.field).toHaveBeenCalledWith(expect.anything(), { companyId: "co1", prospectId: PID, field: "amount", fireKey: undefined });
  });
  it("other fields run no field agents", async () => {
    await post({ action: "set", kind: "source", value: "Referral" });
    await runAfters();
    expect(agents.field).not.toHaveBeenCalled();
  });
  // C-ENG-04 (Gong builder 4): an outcome saved before the call was put on the deal runs its outcome agents on the link.
  it("linking a call runs its call-added agents and its outcome agents; a refused link runs neither", async () => {
    const SID = "33333333-3333-4333-8333-333333333333";
    expect((await post({ action: "link", sessionId: SID })).status).toBe(200);
    await runAfters();
    expect(agents.linked).toHaveBeenCalledWith(expect.anything(), { companyId: "co1", prospectId: PID, sessionId: SID });
    expect(agents.outcome).toHaveBeenCalledWith(null, { companyId: "co1", sessionId: SID });
    agents.outcome.mockClear();
    agents.linked.mockClear();
    agents.linkErr = { code: "23505", message: "dup" };
    expect((await post({ action: "link", sessionId: SID })).status).toBe(409);
    await runAfters();
    expect(agents.outcome).not.toHaveBeenCalled();
    expect(agents.linked).not.toHaveBeenCalled();
  });
  // C-AI-60 (2027-01-02): a saved change checks the deal's at-risk agents after the reply; a refused change checks nothing.
  it("a saved change checks the deal's at-risk agents after the reply; a refused one doesn't", async () => {
    expect((await post({ action: "set", kind: "close_date", value: "2026-11-01" })).status).toBe(200);
    expect(atRiskNow).not.toHaveBeenCalled();
    await runAfters();
    expect(atRiskNow).toHaveBeenCalledWith(expect.anything(), { companyId: "co1", prospectId: PID });
    atRiskNow.mockClear();
    expect((await post({ action: "set", kind: "nope", value: 1 })).status).toBe(400);
    await runAfters();
    expect(atRiskNow).not.toHaveBeenCalled();
  });
  it("a call linked, a contact added or removed also check the at-risk agents; a refused link doesn't (review round 76)", async () => {
    const SID = "33333333-3333-4333-8333-333333333333";
    expect((await post({ action: "link", sessionId: SID })).status).toBe(200);
    await runAfters();
    expect(atRiskNow).toHaveBeenCalledTimes(1);
    for (const role of ["champion", "removed"]) {
      expect((await post({ action: "contact", contactId: CID, role })).status).toBe(200);
      await runAfters();
    }
    expect(atRiskNow).toHaveBeenCalledTimes(3);
    // A to-do added from the deal (a missing to-do is one of the warnings).
    expect((await post({ action: "todo", title: "Send the quote", due: "2027-01-05" })).status).toBe(200);
    await runAfters();
    expect(atRiskNow).toHaveBeenCalledTimes(4);
    expect(atRiskNow).toHaveBeenLastCalledWith(expect.anything(), { companyId: "co1", prospectId: PID });
    atRiskNow.mockClear();
    agents.linkErr = { code: "23505", message: "dup" };
    expect((await post({ action: "link", sessionId: SID })).status).toBe(409);
    await runAfters();
    expect(atRiskNow).not.toHaveBeenCalled();
  });
});
