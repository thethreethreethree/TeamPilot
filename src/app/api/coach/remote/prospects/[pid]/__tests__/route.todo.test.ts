import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * C-DEAL-53: a deal to-do goes to the deal's rep, or to a teammate in the same company; anyone else is refused (400) and
 * nothing is created.
 */
const st = vi.hoisted(() => ({ inserts: [] as Array<{ table: string; row: Record<string, unknown> }>, profileReads: [] as Array<Record<string, unknown>>, dealRep: "rep-1", pErr: false, linkCode: null as string | null }));
vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), after: () => {} }));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => ({ userId: "rep-1", companyId: "co1" })) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
const PEOPLE: Record<string, string> = { "rep-1": "Rae", "22222222-2222-4222-8222-222222222222": "Sam", "44444444-4444-4444-8444-444444444444": "Out of line", "55555555-5555-4555-8555-555555555555": "Gone" };
const REMOVED = new Set(["55555555-5555-4555-8555-555555555555"]);
const SEES = vi.hoisted(() => ({ view: new Set(["22222222-2222-4222-8222-222222222222"]), co: new Set<string>(), fail: false }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    rpc: async (fn: string, args: Record<string, unknown>) =>
      SEES.fail ? { data: null, error: { message: "x" } }
      : fn === "rss_can_view_rep" ? { data: SEES.view.has(String(args.viewer)), error: null }
      : fn === "rss_is_co_owner" ? { data: SEES.co.has(String(args.p_user)), error: null }
      : { data: null, error: { message: "unknown" } },
    from: () => {
      const f: Record<string, unknown> = {};
      const q: Record<string, unknown> = {};
      q.select = () => q;
      q.eq = (k: string, v: unknown) => ((f[k] = v), q);
      q.neq = (k: string, v: unknown) => ((f[`not.${k}`] = v), q);
      q.maybeSingle = async () => {
        st.profileReads.push({ ...f });
        // Review 2026-12-14: the route must ask for an active person; a removed one is in PEOPLE but must not come back.
        const removed = REMOVED.has(String(f.id)) && f["not.status"] === "removed";
        return { data: f.company_id === "co1" && PEOPLE[String(f.id)] && !removed ? { full_name: PEOPLE[String(f.id)] } : null, error: null };
      };
      return q;
    },
  }),
}));
vi.mock("@/lib/api/callerScopedDb", () => ({
  callerScopedDb: () => ({
    from: (table: string) => {
      const q: Record<string, unknown> = {};
      for (const m of ["select", "eq", "in", "is", "neq", "order", "limit"]) q[m] = () => q;
      q.maybeSingle = async () =>
        st.pErr && table === "remote_prospects_current"
          ? { data: null, error: { message: "connection reset" } }
          : { data: table === "remote_prospects_current" ? { id: "d1", name: "Acme", rep_id: st.dealRep, company_id: "co1" } : null, error: null };
      q.then = (res: (v: unknown) => unknown) => res({ data: [], error: null });
      q.insert = (row: Record<string, unknown>) => {
        st.inserts.push({ table, row });
        const err = table === "remote_prospect_calls" && st.linkCode ? { code: st.linkCode, message: "x" } : null;
        const r: Record<string, unknown> = { error: err };
        r.select = () => ({ single: async () => ({ data: { id: "t1" }, error: null }) });
        r.then = (res: (v: unknown) => unknown) => res({ error: err });
        return r;
      };
      return q;
    },
  }),
}));
import { POST } from "../route";

const PID = "11111111-1111-4111-8111-111111111111";
const post = (b: unknown) => POST(new Request(`http://x/api/coach/remote/prospects/${PID}`, { method: "POST", body: JSON.stringify(b), headers: { "content-type": "application/json" } }) as never, { params: Promise.resolve({ pid: PID }) });
beforeEach(() => {
  st.inserts = [];
  st.profileReads = [];
  st.dealRep = "rep-1";
  st.pErr = false;
  st.linkCode = null;
});

describe("deal writes fail honestly (review 2026-12-14)", () => {
  it("a to-do on a removed rep's deal, with no one picked, is a 409 and creates nothing", async () => {
    st.dealRep = "55555555-5555-4555-8555-555555555555";
    const r = await post({ action: "todo", title: "Call back", due: null });
    expect(r.status).toBe(409);
    const j = await r.json();
    expect(j.error).toMatch(/no longer on the team/);
    expect(j.code).toBe("rep_gone"); // the account page, with no picker, says its own next step from this (review round 56)
    expect(st.inserts.some((i) => i.table === "tasks")).toBe(false);
  });
  it("on a removed rep's deal, picking an active teammate still works", async () => {
    st.dealRep = "55555555-5555-4555-8555-555555555555";
    SEES.view.add("22222222-2222-4222-8222-222222222222");
    expect((await post({ action: "todo", title: "x", due: null, assigneeId: "22222222-2222-4222-8222-222222222222" })).status).toBe(200);
  });
  it("a failed deal read is a 500, never 'Prospect not found'", async () => {
    st.pErr = true;
    expect((await post({ action: "todo", title: "x", due: null })).status).toBe(500);
  });
  it("linking a call: RLS refusal 403, unknown call 404, duplicate 409, anything else 500", async () => {
    const SID = "33333333-3333-4333-8333-333333333333";
    for (const [code, status] of [["42501", 403], ["23503", 404], ["23505", 409], ["57014", 500]] as const) {
      st.linkCode = code;
      expect((await post({ action: "link", sessionId: SID })).status).toBe(status);
    }
    st.linkCode = null;
    expect((await post({ action: "link", sessionId: SID })).status).toBe(200);
  });
});

describe("deal to-do for a teammate (C-DEAL-53)", () => {
  it("without a choice: the deal's rep", async () => {
    expect((await post({ action: "todo", title: "Call back", due: null })).status).toBe(200);
    expect(st.inserts.find((i) => i.table === "tasks")!.row).toMatchObject({ assignee_user_id: "rep-1", assignee: "Rae" });
  });
  it("a teammate in the company: theirs, read pinned to the company", async () => {
    expect((await post({ action: "todo", title: "Send pricing", due: "2026-12-20", assigneeId: "22222222-2222-4222-8222-222222222222" })).status).toBe(200);
    expect(st.inserts.find((i) => i.table === "tasks")!.row).toMatchObject({ assignee_user_id: "22222222-2222-4222-8222-222222222222", assignee: "Sam" });
    expect(st.profileReads.at(-1)).toMatchObject({ company_id: "co1", id: "22222222-2222-4222-8222-222222222222" });
    expect(st.inserts.some((i) => i.table === "remote_prospect_tasks")).toBe(true);
  });
  it("a teammate who can't open the deal is refused (the task would show its name); a co-owner may take it; a failed check is a 500", async () => {
    const out = "44444444-4444-4444-8444-444444444444";
    const r = await post({ action: "todo", title: "x", due: null, assigneeId: out });
    expect(r.status).toBe(400);
    expect((await r.json()).error).toMatch(/can't open this deal/);
    expect(st.inserts).toEqual([]);
    SEES.co.add(out);
    expect((await post({ action: "todo", title: "x", due: null, assigneeId: out })).status).toBe(200);
    SEES.co.delete(out);
    SEES.fail = true;
    expect((await post({ action: "todo", title: "x", due: null, assigneeId: "22222222-2222-4222-8222-222222222222" })).status).toBe(500);
    SEES.fail = false;
  });
  it("someone not in the company is refused and nothing is created; a malformed id is a 400", async () => {
    expect((await post({ action: "todo", title: "x", due: null, assigneeId: "33333333-3333-4333-8333-333333333333" })).status).toBe(400);
    expect((await post({ action: "todo", title: "x", due: null, assigneeId: "sam" })).status).toBe(400);
    expect(st.inserts).toEqual([]);
  });
  it("a removed teammate is refused and nothing is created (review 2026-12-14)", async () => {
    const before = st.inserts.length;
    const res = await post({ action: "todo", title: "Call back", due: null, assigneeId: "55555555-5555-4555-8555-555555555555" });
    expect(res.status).toBe(400);
    expect(st.inserts.length).toBe(before);
    expect(st.profileReads.at(-1)).toMatchObject({ "not.status": "removed" });
  });
});
