import { describe, it, expect, vi, beforeEach } from "vitest";

/** GET /api/coach/remote/prospects/:pid — a failed read is "couldn't load", never an empty prospect (2026-11-23). */

const answers = vi.hoisted(() => ({} as Record<string, { data: unknown; error: { message: string } | null }>));

vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => ({ userId: "rep-1", companyId: "co1" })) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
// 0465: the do-not-contact verdict (optOut.ts) is its own module's job; here it says c1 asked not to be contacted.
const dnc = vi.hoisted(() => ({ out: new Set(["c1"]) as Set<string> | "failed" }));
vi.mock("@/lib/coach/remote/engage/optOut", () => ({ optedOutContacts: vi.fn(async () => dnc.out) }));
vi.mock("@/lib/api/callerScopedDb", () => ({
  callerScopedDb: () => ({
    from: (table: string) => {
      const answer = answers[table] ?? { data: [], error: null };
      const q: Record<string, unknown> = {};
      for (const m of ["select", "eq", "in", "is", "neq", "order", "limit"]) q[m] = () => q;
      q.maybeSingle = async () => answer;
      q.range = async (from: number) => (from === 0 || answer.error ? answer : { data: [], error: null });
      q.then = (res: (v: unknown) => unknown) => res(answer);
      return q;
    },
  }),
}));

import { GET } from "../route";

const PID = "11111111-1111-4111-8111-111111111111";
const call = () => GET(new Request(`http://x/api/coach/remote/prospects/${PID}`) as never, { params: Promise.resolve({ pid: PID }) });
const boom = { data: null, error: { message: "boom" } };

beforeEach(() => {
  for (const k of Object.keys(answers)) delete answers[k];
  answers.remote_prospects_current = { data: { id: PID, name: "Pat", account_id: "a1" }, error: null };
  answers.accounts_current = { data: { id: "a1", name: "Acme" }, error: null };
  answers.deal_contacts_current = { data: [{ contact_id: "c1", role: "champion" }], error: null };
  answers.contacts_current = { data: [{ id: "c1", name: "Dana", title: "VP Sales", account_id: "a1" }], error: null };
  answers.remote_prospect_calls = { data: [{ session_id: "s1", created_at: "2026-11-20" }], error: null };
  answers.remote_prospect_tasks = { data: [{ task_id: "t1" }], error: null };
  answers.coaching_sessions = { data: [{ id: "s1", client_label: "Pat", context: "phone", started_at: "2026-11-20", outcome: null }], error: null };
  answers.tasks = { data: [{ id: "t1", title: "Call back", status: null, due_date: null }], error: null };
});

describe("one prospect", () => {
  it("0457: lists the deal's moves with names; a failed moves read is a 500, not 'never moved'", async () => {
    answers.deal_rep_moves = { data: [{ from_rep: "u-old", to_rep: "u-new", moved_by: "u-adm", todos_moved: 3, created_at: "2026-12-08T10:00:00Z" }], error: null };
    answers.profiles = { data: [{ id: "u-old", full_name: "Olive" }, { id: "u-new", full_name: "Nia" }, { id: "u-adm", full_name: "Ada" }], error: null };
    const body = await (await call()).json();
    expect(body.moves).toEqual([{ from: "u-old", to: "u-new", by: "u-adm", todosMoved: 3, at: "2026-12-08T10:00:00Z" }]);
    expect(body.actors).toEqual({ "u-old": "Olive", "u-new": "Nia", "u-adm": "Ada" });
    answers.deal_rep_moves = boom;
    expect((await call()).status).toBe(500);
  });
  it("0463: carries the deal's latest region and product line; a failed read is a 500, never 'not set'", async () => {
    answers.remote_prospect_events = { data: [{ value: { text: "EMEA" }, created_at: "2026-12-01" }], error: null };
    const body = await (await call()).json();
    expect(body).toMatchObject({ region: "EMEA", productLine: "EMEA", forecastCategory: null });
    answers.remote_prospect_events = boom;
    expect((await call()).status).toBe(500);
  });
  it("loads its calls and to-dos", async () => {
    const res = await call();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.calls.map((c: { id: string }) => c.id)).toEqual(["s1"]);
    expect(body.todos.map((t: { id: string }) => t.id)).toEqual(["t1"]);
    expect(body.todos[0].forName).toBeNull();
    // Revenue Phase 1 (0370): its account and contacts, each contact with its role and rank.
    expect(body.account).toEqual({ id: "a1", name: "Acme" });
    expect(body.contacts).toEqual([{ id: "c1", name: "Dana", title: "VP Sales", rank: "vp", accountId: "a1", email: null, phone: null, role: "champion", doNotContact: true }]);
    // A verdict that couldn't be read is null per contact, never "fine to contact".
    dnc.out = "failed";
    expect((await (await call()).json()).contacts[0].doNotContact).toBeNull();
    dnc.out = new Set(["c1"]);
  });

  it("C-DEAL-73: which of the deal's calls each contact was on; a failed read is null, never 'on no call'", async () => {
    answers.call_contacts_current = { data: [{ contact_id: "c1", session_id: "s1" }], error: null };
    const j = await (await call()).json();
    expect(j.attendance).toEqual({ c1: { on: 1, of: 1, last: "2026-11-20", marks: [{ sessionId: "s1", at: "2026-11-20", on: true }] } });
    expect(j.contacts).toHaveLength(1);
    answers.call_contacts_current = boom;
    const k = await (await call()).json();
    expect(k.attendance).toBeNull();
    expect(k.contacts).toHaveLength(1);
  });

  it("C-DEAL-53: a to-do for a teammate names them; the deal's rep's own isn't tagged", async () => {
    answers.remote_prospects_current = { data: { id: PID, name: "Pat", account_id: "a1", rep_id: "rep-1" }, error: null };
    answers.tasks = { data: [{ id: "t1", title: "Call back", status: null, due_date: null, assignee: "Rae", assignee_user_id: "rep-1" }, { id: "t2", title: "Pricing", status: null, due_date: null, assignee: "Sam", assignee_user_id: "u-sam" }], error: null };
    answers.remote_prospect_tasks = { data: [{ task_id: "t1" }, { task_id: "t2" }], error: null };
    const body = await (await call()).json();
    expect(Object.fromEntries(body.todos.map((t: { id: string; forName: string | null }) => [t.id, t.forName]))).toEqual({ t1: null, t2: "Sam" });
  });

  for (const table of ["accounts_current", "deal_contacts_current"]) {
    it(`says it couldn't load — not 'no account / no contacts' — when ${table} fails`, async () => {
      answers[table] = boom;
      const res = await call();
      expect(res.status).toBe(500);
    });
  }

  for (const table of ["coaching_sessions", "tasks"]) {
    it(`says it couldn't load — not 'no ${table === "tasks" ? "to-dos" : "calls"}' — when ${table} fails`, async () => {
      answers[table] = boom;
      const res = await call();
      expect(res.status).toBe(500);
      expect((await res.json()).error).toMatch(/couldn't load this prospect/i);
    });
  }
  it("a split that couldn't be read is said (splitFailed), never shown as no split (0394)", async () => {
    answers.deal_splits_current = boom;
    const j = await (await call()).json();
    expect(j).toMatchObject({ split: null, splitFailed: true });
    answers.deal_splits_current = { data: [{ prospect_id: PID, shares: [{ user_id: "rep-1", pct: 50 }, { user_id: "x", pct: 50 }] }], error: null };
    expect(await (await call()).json()).toMatchObject({ splitFailed: false, split: [{ userId: "rep-1", pct: 50 }, { userId: "x", pct: 50 }] });
  });
});
