import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * /api/coach/remote/ai-fields (0470; C-AI-09). Pinned: the list is checked with words before the database's CHECK; a
 * kept id stays, a new field gets one; the insert policy's refusal is a 403 in words; GET says unavailable before 0470.
 */
const st = vi.hoisted(() => ({ inserts: [] as unknown[], insertError: null as { code?: string; message: string } | null, read: { data: null as unknown, error: null as unknown } }));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => ({ userId: "mgr", companyId: "co1" })) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/api/callerScopedDb", () => ({
  callerScopedDb: () => ({
    from: () => {
      const q: Record<string, unknown> = {};
      q.select = () => q;
      q.maybeSingle = async () => st.read;
      q.insert = async (row: unknown) => (st.inserts.push(row), { error: st.insertError });
      return q;
    },
  }),
}));
import { GET, POST } from "../route";

const post = (b: unknown) => POST(new Request("http://x/api/coach/remote/ai-fields", { method: "POST", body: JSON.stringify(b), headers: { "content-type": "application/json" } }) as never);
const get = () => GET(new Request("http://x/api/coach/remote/ai-fields") as never);
beforeEach(() => {
  st.inserts = [];
  st.insertError = null;
  st.read = { data: null, error: null };
});

describe("company AI fields", () => {
  it("saves the list: a kept id stays, a new field gets one", async () => {
    const r = await post({ fields: [{ id: "budget", name: "Budget", question: "Money?", type: "yes_no" }, { name: "Size", question: "How big?", type: "choice", options: ["S", "L"] }] });
    expect(r.status).toBe(200);
    const row = st.inserts[0] as { company_id: string; actor_id: string; fields: Array<{ id: string }> };
    expect(row).toMatchObject({ company_id: "co1", actor_id: "mgr" });
    expect(row.fields[0]!.id).toBe("budget");
    expect(row.fields[1]!.id).toMatch(/^size-[a-z0-9]+$/);
  });
  it("a list that doesn't fit is a 400 in words, before the database", async () => {
    const r = await post({ fields: [{ name: "Size", question: "q", type: "choice", options: ["only"] }] });
    expect(r.status).toBe(400);
    expect((await r.json()).error).toMatch(/2–12 choices/);
    expect(st.inserts).toEqual([]);
  });
  it("a non-manager is refused by the policy: 403 in words", async () => {
    st.insertError = { code: "42501", message: "rls" };
    const r = await post({ fields: [{ name: "A", question: "q", type: "text" }] });
    expect(r.status).toBe(403);
    expect((await r.json()).error).toMatch(/manager or admin/);
  });
  it("GET: the list, none yet, and unavailable before 0470", async () => {
    st.read = { data: { fields: [{ id: "a" }] }, error: null };
    expect(await (await get()).json()).toEqual({ available: true, fields: [{ id: "a" }] });
    st.read = { data: null, error: null };
    expect(await (await get()).json()).toEqual({ available: true, fields: null });
    st.read = { data: null, error: { code: "PGRST205", message: "missing" } };
    expect(await (await get()).json()).toEqual({ available: false, fields: null });
  });
});
