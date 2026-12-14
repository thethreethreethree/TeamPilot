import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * add_to_flow (0432; Gong F27.4). Pinned: the deal's current contacts (or one role) are enrolled as the deal's rep, made
 * by the agent's owner; anyone who asked not to be contacted is left out; already-in is counted, not a failure; a flow
 * the owner can't use, or any failed read, enrols nobody; a test run enrols nobody. canUseFlow: both sides of each term.
 */
const st = vi.hoisted(() => ({
  flow: { id: "f1", name: "Follow-up", company_id: "co1", owner_id: "mgr", is_company: false, retired_at: null } as Record<string, unknown> | null,
  links: [] as Array<{ contact_id: string; role: string }>,
  enrolments: [] as Array<{ id: string; contact_id: string }>,
  optedOut: [] as Array<{ enrolment_id: string }>,
  failOn: "" as string,
  dupes: new Set<string>(),
  inserts: [] as Array<{ table: string; row: Record<string, unknown> }>,
  repStatus: "active" as string,
}));
vi.mock("server-only", () => ({}));
vi.mock("../../webhooks", () => ({ webhooksConfigured: () => true }));
vi.mock("../../revenue/dealCalls", () => ({ loadDealCalls: vi.fn() }));
vi.mock("../../revenue/dealBriefRun", () => ({ writeDealBrief: vi.fn() }));
vi.mock("../../hidePhrases", () => ({ hiddenFrom: vi.fn(async () => new Set()) }));
import { canUseFlow, runAgent } from "../agents";
const admin = {
  from: (table: string) => {
    const q: Record<string, unknown> = {};
    for (const m of ["select", "eq", "neq", "in", "is", "limit", "contains", "order", "range"]) q[m] = () => q;
    const err = st.failOn === table ? { message: "boom" } : null;
    q.maybeSingle = async () => ({ data: table === "remote_prospects_current" ? { id: "d1", name: "Acme", rep_id: "rep-1", status: "open", stage_label: null } : table === "engage_flows" ? st.flow : table === "profiles" ? { status: st.repStatus, full_name: "Rep" } : null, error: err });
    q.then = (r: (v: unknown) => unknown) => r({ data: err ? null : table === "deal_contacts_current" ? st.links : table === "engage_enrolments" ? st.enrolments : table === "engage_activities" ? st.optedOut : [], error: err });
    q.insert = (row: Record<string, unknown>) => {
      st.inserts.push({ table, row });
      const e = table === "engage_enrolments" && st.dupes.has(String(row.contact_id)) ? { code: "23505", message: "dupe" } : null;
      return Object.assign(Promise.resolve({ error: e }), { select: () => ({ single: async () => ({ data: { id: "x" }, error: null }) }) });
    };
    return q;
  },
  rpc: async () => ({ data: true, error: null }),
} as never;
const agent = (role?: "decision_maker" | "champion" | "user") => ({ id: "a1", company_id: "co1", owner_id: "mgr", name: "Lost review", trigger: { kind: "call_linked" as const }, actions: [{ kind: "add_to_flow" as const, flow_id: "f1", ...(role ? { role } : {}) }] });
const enrolled = () => st.inserts.filter((i) => i.table === "engage_enrolments").map((i) => i.row.contact_id);
beforeEach(() => {
  st.repStatus = "active";
  st.flow = { id: "f1", name: "Follow-up", company_id: "co1", owner_id: "mgr", is_company: false, retired_at: null };
  st.links = [{ contact_id: "c1", role: "decision_maker" }, { contact_id: "c2", role: "champion" }, { contact_id: "c3", role: "user" }];
  st.enrolments = [];
  st.optedOut = [];
  st.failOn = "";
  st.dupes = new Set();
  st.inserts = [];
});

describe("agent add_to_flow", () => {
  it("enrols every current contact as the deal's rep, made by the agent's owner", async () => {
    const r = await runAgent(admin, agent(), "d1", false);
    expect(enrolled()).toEqual(["c1", "c2", "c3"]);
    expect(st.inserts[0]!.row).toMatchObject({ company_id: "co1", flow_id: "f1", prospect_id: "d1", rep_id: "rep-1", created_by: "mgr" });
    expect(r.results[0]).toEqual({ kind: "add_to_flow", ok: true, detail: "Added 3 contacts to “Follow-up”." });
  });
  it("a role picks only those contacts", async () => {
    const r = await runAgent(admin, agent("champion"), "d1", false);
    expect(enrolled()).toEqual(["c2"]);
    expect(r.results[0]!.detail).toBe("Added 1 champion contact to “Follow-up”.");
  });
  it("leaves out anyone who asked not to be contacted, and counts who's already in", async () => {
    st.enrolments = [{ id: "e9", contact_id: "c1" }];
    st.optedOut = [{ enrolment_id: "e9" }];
    st.dupes = new Set(["c3"]);
    const r = await runAgent(admin, agent(), "d1", false);
    expect(enrolled()).toEqual(["c2", "c3"]);
    expect(r.results[0]).toEqual({ kind: "add_to_flow", ok: true, detail: "Added 1 contact to “Follow-up”; 1 already in it; 1 asked not to be contacted." });
  });
  it.each([
    ["retired", { retired_at: "2026-12-01T00:00:00Z" }],
    ["someone else's personal flow", { owner_id: "other" }],
    ["another company's", { company_id: "co2" }],
  ])("a %s flow: nobody is added", async (_n, patch) => {
    st.flow = { ...st.flow!, ...patch };
    const r = await runAgent(admin, agent(), "d1", false);
    expect(enrolled()).toEqual([]);
    expect(r.results[0]!.ok).toBe(false);
  });
  it.each(["engage_flows", "deal_contacts_current", "engage_enrolments", "engage_activities"])("a failed read of %s enrols nobody and says so", async (table) => {
    st.failOn = table;
    st.enrolments = [{ id: "e1", contact_id: "c1" }]; // someone with history, so the opt-out read happens
    const r = await runAgent(admin, agent(), "d1", false);
    expect(enrolled()).toEqual([]);
    expect(r.results[0]).toMatchObject({ ok: false, detail: expect.stringMatching(/nobody was added/) });
  });
  it("no contacts with that role: nothing to do, not a failure", async () => {
    st.links = [{ contact_id: "c3", role: "user" }];
    const r = await runAgent(admin, agent("decision_maker"), "d1", false);
    expect(r.results[0]).toEqual({ kind: "add_to_flow", ok: true, detail: "No decision maker contacts on the deal; nobody was added." });
  });
  it("a test run enrols nobody", async () => {
    const r = await runAgent(admin, agent("user"), "d1", true);
    expect(enrolled()).toEqual([]);
    expect(r.results[0]!.detail).toBe("Would add the deal's user contacts to the flow.");
  });
});

describe("canUseFlow — each term both ways", () => {
  const a = { company_id: "co1", owner_id: "mgr" };
  const f = { company_id: "co1", owner_id: "mgr", is_company: false, retired_at: null as string | null };
  it("own live flow yes; company flow of someone else yes", () => {
    expect(canUseFlow(f, a)).toBe(true);
    expect(canUseFlow({ ...f, owner_id: "x", is_company: true }, a)).toBe(true);
  });
  it("someone else's personal, retired, other company, or missing: no", () => {
    expect(canUseFlow({ ...f, owner_id: "x" }, a)).toBe(false);
    expect(canUseFlow({ ...f, retired_at: "2026-12-01" }, a)).toBe(false);
    expect(canUseFlow({ ...f, is_company: true, company_id: "co2" }, a)).toBe(false);
    expect(canUseFlow(null, a)).toBe(false);
  });
});

describe("optedOutContacts — a full page is not an answer", () => {
  it("1000 enrolments back (the server's cap): 'failed', so nobody is enrolled", async () => {
    const { optedOutContacts } = await import("../optOut");
    st.enrolments = Array.from({ length: 1000 }, (_, i) => ({ id: `e${i}`, contact_id: "c1" }));
    expect(await optedOutContacts(admin, "co1", ["c1"])).toBe("failed");
    st.enrolments = Array.from({ length: 999 }, (_, i) => ({ id: `e${i}`, contact_id: "c1" }));
    expect(await optedOutContacts(admin, "co1", ["c1"])).toEqual(new Set());
  });
  it("a removed rep's deal: nobody is enrolled under them, and the run says why (review 2026-12-14)", async () => {
    st.repStatus = "removed";
    const r = await runAgent(admin, agent(), "d1", false);
    expect(enrolled()).toEqual([]);
    expect(r.results[0]).toMatchObject({ kind: "add_to_flow", ok: false, detail: expect.stringMatching(/no longer on the team/) });
  });
  it("a removed rep's deal: no to-do and no rep notification", async () => {
    st.repStatus = "removed";
    const a = { ...agent(), actions: [{ kind: "todo" as const, title: "Call", due_days: 1 }, { kind: "notify" as const, to: "rep" as const }] };
    const r = await runAgent(admin, a as never, "d1", false);
    expect(st.inserts.filter((x) => x.table === "tasks" || x.table === "manager_notifications")).toEqual([]);
    expect(r.results.every((x) => !x.ok && /no longer on the team/.test(x.detail))).toBe(true);
  });
});
