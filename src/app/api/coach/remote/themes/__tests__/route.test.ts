import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Theme Spotter (0424, F14.1/F14.2): a manager's question reads the customers' side of the calls the manager can open,
 * records the analysis, and stores the themes after the reply — quotes as call/line references only.
 */
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/requireSalesCoachManager", () => ({ requireSalesCoachManager: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
const later = vi.hoisted(() => ({ fns: [] as Array<() => Promise<void>> }));
vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), after: (fn: () => Promise<void>) => void later.fns.push(fn) }));
vi.mock("@/lib/claude", () => ({ themeSpotterCoach: vi.fn() }));

const st = vi.hoisted(() => ({
  monthCount: 0,
  calls: [] as string[],
  lines: {} as Record<string, Array<{ seq: number; text: string }>>,
  inserts: [] as Array<{ table: string; row: Record<string, unknown> }>,
}));
const caller = {
  from: (table: string) => {
    const f: Record<string, unknown> = {};
    const b: Record<string, unknown> = {};
    for (const m of ["select", "in", "neq", "not", "gte", "order", "limit", "range"]) b[m] = () => b;
    b.eq = (k: string, v: unknown) => ((f[k] = v), b);
    b.then = (res: (v: unknown) => unknown) => {
      if (table === "theme_analyses") return res({ count: st.monthCount, data: [], error: null });
      if (table === "coaching_sessions") return res({ data: st.calls.map((id) => ({ id })), error: null });
      if (table === "coaching_transcript_segments_current") return res({ data: st.lines[String(f.session_id)] ?? [], error: null });
      return res({ data: [], error: null });
    };
    return b;
  },
};
vi.mock("@/lib/api/callerScopedDb", () => ({ callerScopedDb: () => caller }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (table: string) => {
      const b: Record<string, unknown> = {};
      b.insert = (row: Record<string, unknown>) => (st.inserts.push({ table, row }), b);
      b.select = () => b;
      b.maybeSingle = async () => ({ data: { id: "an-1" }, error: null });
      b.then = (res: (v: unknown) => unknown) => res({ error: null });
      return b;
    },
  }),
}));

import { requireSalesCoachManager } from "@/lib/api/requireSalesCoachManager";
import { themeSpotterCoach } from "@/lib/claude";
import { POST } from "../route";

const mock = (f: unknown) => f as ReturnType<typeof vi.fn>;
const req = (body: unknown) => new Request("http://t/api/coach/remote/themes", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }) as never;

beforeEach(() => {
  vi.clearAllMocks();
  later.fns = [];
  st.monthCount = 0;
  st.inserts = [];
  st.calls = ["s1", "s2"];
  st.lines = { s1: [{ seq: 4, text: "it is too expensive for us" }], s2: [{ seq: 2, text: "ok" }, { seq: 3, text: "my partner needs to approve this first" }] };
  mock(requireSalesCoachManager).mockResolvedValue({ userId: "m1", companyId: "co1" });
});

describe("POST /api/coach/remote/themes", () => {
  it("records the calls read (customer lines of 4+ words) and stores the themes after the reply, quotes as references", async () => {
    mock(themeSpotterCoach).mockResolvedValue({ suppressed: false, text: JSON.stringify({ themes: [{ title: "Price", summary: "Costly.", quotes: [{ call: 1, seq: 4 }, { call: 2, seq: 2 }] }] }) });
    const res = await POST(req({ question: "Why do they hesitate?", days: 90 }));
    expect(res.status).toBe(202);
    expect(st.inserts[0]).toMatchObject({ table: "theme_analyses", row: { company_id: "co1", created_by: "m1", question: "Why do they hesitate?", days: 90, call_ids: ["s1", "s2"] } });
    await later.fns[0]!();
    const result = st.inserts.find((i) => i.table === "theme_analysis_results")!;
    // "ok" (2 words) wasn't shown, so {call:2, seq:2} is dropped; no words are stored, only references.
    expect(result.row).toMatchObject({ analysis_id: "an-1", company_id: "co1", status: "done", themes: [{ title: "Price", summary: "Costly.", quotes: [{ call: 1, seq: 4 }], subthemes: [] }] });
  });
  it("an unreadable answer is recorded as unusable, never as no themes", async () => {
    mock(themeSpotterCoach).mockResolvedValue({ suppressed: false, text: "not json" });
    await POST(req({ question: "Why?", days: 30 }));
    await later.fns[0]!();
    expect(st.inserts.find((i) => i.table === "theme_analysis_results")!.row).toMatchObject({ status: "unusable", themes: [] });
  });
  it("a rep is refused; the monthly cap is a 429; calls with nothing the customer said are a 400", async () => {
    mock(requireSalesCoachManager).mockResolvedValueOnce(null);
    expect((await POST(req({ question: "Why?", days: 30 }))).status).toBe(403);
    st.monthCount = 20;
    expect((await POST(req({ question: "Why?", days: 30 }))).status).toBe(429);
    st.monthCount = 0;
    st.lines = {};
    expect((await POST(req({ question: "Why?", days: 30 }))).status).toBe(400);
    expect(st.inserts).toEqual([]);
  });
});
