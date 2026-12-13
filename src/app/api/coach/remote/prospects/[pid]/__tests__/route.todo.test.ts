import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * C-DEAL-53: a deal to-do goes to the deal's rep, or to a teammate in the same company; anyone else is refused (400) and
 * nothing is created.
 */
const st = vi.hoisted(() => ({ inserts: [] as Array<{ table: string; row: Record<string, unknown> }>, profileReads: [] as Array<Record<string, unknown>> }));
vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), after: () => {} }));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => ({ userId: "rep-1", companyId: "co1" })) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
const PEOPLE: Record<string, string> = { "rep-1": "Rae", "22222222-2222-4222-8222-222222222222": "Sam" };
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: () => {
      const f: Record<string, unknown> = {};
      const q: Record<string, unknown> = {};
      q.select = () => q;
      q.eq = (k: string, v: unknown) => ((f[k] = v), q);
      q.maybeSingle = async () => {
        st.profileReads.push({ ...f });
        return { data: f.company_id === "co1" && PEOPLE[String(f.id)] ? { full_name: PEOPLE[String(f.id)] } : null, error: null };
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
      q.maybeSingle = async () => ({ data: table === "remote_prospects_current" ? { id: "d1", name: "Acme", rep_id: "rep-1", company_id: "co1" } : null, error: null });
      q.then = (res: (v: unknown) => unknown) => res({ data: [], error: null });
      q.insert = (row: Record<string, unknown>) => {
        st.inserts.push({ table, row });
        const r: Record<string, unknown> = { error: null };
        r.select = () => ({ single: async () => ({ data: { id: "t1" }, error: null }) });
        r.then = (res: (v: unknown) => unknown) => res({ error: null });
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
  it("someone not in the company is refused and nothing is created; a malformed id is a 400", async () => {
    expect((await post({ action: "todo", title: "x", due: null, assigneeId: "33333333-3333-4333-8333-333333333333" })).status).toBe(400);
    expect((await post({ action: "todo", title: "x", due: null, assigneeId: "sam" })).status).toBe(400);
    expect(st.inserts).toEqual([]);
  });
});
