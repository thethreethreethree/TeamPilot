import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * /api/coach/remote/ai-fields/board (0470; C-AI-09). Pinned: each deal's cells come from the replay, through the
 * caller's client and pinned to their company; an AI answer citing a call hidden from the reader is left out (a
 * person's value stays); a failed read is a 500; no list or no table is said, not a failure.
 */
const st = vi.hoisted(() => ({
  set: { data: { fields: [{ id: "budget", name: "Budget", question: "q", type: "yes_no" }, { id: "pain", name: "Pain", question: "q", type: "text" }] } as unknown, error: null as unknown },
  rows: [] as unknown[],
  rowsError: null as unknown,
  hidden: new Set<string>(),
  eqs: [] as Array<[string, unknown]>,
  froms: [] as string[],
  viewMissing: false,
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => ({ userId: "u1", companyId: "co1" })) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn(() => ({})) }));
vi.mock("@/lib/coach/remote/hidePhrases", () => ({ hiddenFrom: vi.fn(async () => st.hidden) }));
vi.mock("@/lib/coach/remote/revenue/briefAccess", () => ({ notOpenableBy: vi.fn(async () => st.hidden) }));
vi.mock("@/lib/api/callerScopedDb", () => ({
  callerScopedDb: () => ({
    from: (t: string) => {
      st.froms.push(t);
      const q: Record<string, unknown> = {};
      q.select = () => q;
      q.order = () => q;
      q.eq = (k: string, v: unknown) => (st.eqs.push([k, v]), q);
      q.maybeSingle = async () => st.set;
      q.range = async (f: number) =>
        t === "deal_ai_field_values_live" && st.viewMissing
          ? { data: null, error: { code: "PGRST205", message: "no such view" } }
          : f > 0 ? { data: [], error: null } : { data: st.rowsError ? null : st.rows, error: st.rowsError };
      return q;
    },
  }),
}));
import { GET } from "../route";

const get = async () => GET(new Request("http://x/api/coach/remote/ai-fields/board") as never);
const row = (prospect_id: string, field_id: string, field_type: string, action: string, value: unknown, cites: unknown = null) => ({ id: 1, prospect_id, field_id, field_type, action, value, cites, actor_id: "u1", created_at: "x" });
beforeEach(() => {
  st.set = { data: { fields: [{ id: "budget", name: "Budget", question: "q", type: "yes_no" }, { id: "pain", name: "Pain", question: "q", type: "text" }] }, error: null };
  st.rows = [];
  st.rowsError = null;
  st.hidden = new Set();
  st.eqs = [];
  st.froms = [];
  st.viewMissing = false;
});

describe("AI fields on the board", () => {
  it("each deal's cells from the replay, pinned to the company", async () => {
    st.rows = [row("d1", "budget", "yes_no", "write", { yes: true }), row("d1", "pain", "text", "ai_suggest", { text: "Slow" }, [{ sessionId: "s1", seq: 1 }]), row("d2", "budget", "text", "write", { text: "wrong type" })];
    const j = await (await get()).json();
    expect(j.cells).toEqual({ d1: { budget: { word: "Yes", key: "yes", fromAi: false, validated: false }, pain: { word: "Slow", key: "(set)", fromAi: true, validated: false } } });
    expect(st.eqs).toContainEqual(["company_id", "co1"]);
  });
  it("an AI answer citing a hidden call is left out; a person's value stays", async () => {
    st.rows = [row("d1", "budget", "yes_no", "write", { yes: true }), row("d1", "pain", "text", "ai_suggest", { text: "Slow" }, [{ sessionId: "hid", seq: 1 }])];
    st.hidden = new Set(["hid"]);
    expect((await (await get()).json()).cells).toEqual({ d1: { budget: { word: "Yes", key: "yes", fromAi: false, validated: false } } });
  });
  it("a failed read is a 500; no list, or no table yet, is said", async () => {
    st.rowsError = { message: "boom" };
    expect((await get()).status).toBe(500);
    st.set = { data: null, error: null };
    expect(await (await get()).json()).toEqual({ available: true, fields: null, cells: {} });
    st.set = { data: null, error: { code: "42P01", message: "missing" } };
    expect(await (await get()).json()).toEqual({ available: false, fields: null, cells: {} });
  });
  it("reads the short history (0566); before the view exists it reads the whole one, with the same cells", async () => {
    st.rows = [row("d1", "budget", "yes_no", "write", { yes: true })];
    const fromView = await (await get()).json();
    expect(st.froms).toContain("deal_ai_field_values_live");
    expect(st.froms).not.toContain("deal_ai_field_values");
    st.froms = [];
    st.viewMissing = true;
    const fromTable = await (await get()).json();
    expect(st.froms).toContain("deal_ai_field_values");
    expect(fromTable.cells).toEqual(fromView.cells);
  });
});
