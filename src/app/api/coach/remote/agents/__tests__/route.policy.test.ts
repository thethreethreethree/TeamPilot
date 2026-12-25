import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Saving an agent under the company agent policy (C-PLAT-03): an agent whose every action the policy refuses is
 * not saved and the answer says why; one it limits is saved with a notice saying how; one it doesn't touch is saved as
 * before; a policy that can't be read saves nothing.
 */
const st = vi.hoisted(() => ({ policy: { data: [] as unknown[], error: null as unknown }, inserts: [] as unknown[] }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => ({ userId: "mgr", companyId: "co1" })) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/coach/remote/engage/agents", async (orig) => ({ ...(await orig<typeof import("@/lib/coach/remote/engage/agents")>()), runAgent: vi.fn() }));
const q = (table: string) => {
  const b: Record<string, unknown> = {};
  for (const m of ["select", "eq", "is", "order"]) b[m] = () => b;
  b.limit = () => (table === "company_agent_policies" ? Promise.resolve(st.policy) : b);
  b.maybeSingle = async () => ({ data: null, error: null });
  b.insert = (row: unknown) => { st.inserts.push(row); return { select: () => ({ single: async () => ({ data: { id: "ag1" }, error: null }) }) }; };
  return b;
};
vi.mock("@/lib/api/callerScopedDb", () => ({ callerScopedDb: () => ({ from: q }) }));
import { NextRequest } from "next/server";
import { POST } from "../route";

const save = (actions: unknown[]) => POST(new NextRequest("http://x/api", { method: "POST", body: JSON.stringify({ name: "Follow up", trigger: { kind: "call_linked" }, actions }) }));
const policy = (blocked: string[], approval: string[] = []) => ({ data: [{ blocked_actions: blocked, approval_actions: approval, set_by: "adm", created_at: "t" }], error: null });
beforeEach(() => {
  st.policy = { data: [], error: null };
  st.inserts = [];
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("agents route: the company agent policy at save", () => {
  it("no policy: saved as before, no notice", async () => {
    const r = await save([{ kind: "todo", title: "Call back" }]);
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ id: "ag1" });
    expect(st.inserts).toHaveLength(1);
  });
  it("every action refused: not saved, and told why in words", async () => {
    st.policy = policy(["todo", "webhook"]);
    const r = await save([{ kind: "todo", title: "Call back" }, { kind: "webhook" }]);
    expect(r.status).toBe(400);
    expect((await r.json()).error).toBe("Your company's agent policy doesn't let agents add to-dos or send webhooks to other systems, so this agent could do nothing. Pick an action the policy allows, or ask a company admin to change the policy.");
    expect(st.inserts).toEqual([]);
  });
  it("some actions refused, or made to wait: saved, and the answer says how", async () => {
    st.policy = policy(["webhook"], ["todo"]);
    const r = await save([{ kind: "todo", title: "Call back" }, { kind: "webhook" }]);
    expect(r.status).toBe(200);
    const j = await r.json();
    expect(j.id).toBe("ag1");
    expect(j.notice).toMatch(/doesn't let agents send webhooks to other systems, so that step is skipped/);
    expect(j.notice).toMatch(/makes agents that add to-dos wait for your approval/);
    expect(st.inserts).toHaveLength(1);
  });
  it("a policy that can't be read saves nothing (500 in words)", async () => {
    st.policy = { data: null as never, error: { code: "57014", message: "timeout" } };
    const r = await save([{ kind: "todo", title: "Call back" }]);
    expect(r.status).toBe(500);
    expect((await r.json()).error).toMatch(/Couldn't check your company's agent policy/);
    expect(st.inserts).toEqual([]);
  });
});
