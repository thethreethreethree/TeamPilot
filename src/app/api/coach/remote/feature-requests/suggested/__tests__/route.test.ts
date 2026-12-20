import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * GET /feature-requests/suggested (C-CS-06): customer lines that read like an ask, not flagged yet, from calls the caller
 * can open; read with a database prefilter and judged in code; nothing written, no AI.
 */
type Filter = { table: string; ops: Array<[string, unknown[]]> };
const st = vi.hoisted(() => ({
  auth: { userId: "u1", companyId: "co1" } as unknown,
  failLines: false,
  missingFlags: false,
  queries: [] as Array<{ table: string; ops: Array<[string, unknown[]]> }>,
}));
const CALLS = [
  { id: "c2", started_at: "2026-12-18T10:00:00Z", audio_started_at: "2026-12-18T10:00:05Z", client_label: "Acme" },
  { id: "c1", started_at: "2026-12-10T10:00:00Z", audio_started_at: null, client_label: "Birch" },
];
const LINES = [
  { id: 1, session_id: "c1", seq: 4, spoken_at: "2026-12-10T10:01:00Z", text: "Do you support single sign on?" },
  { id: 2, session_id: "c1", seq: 6, spoken_at: null, text: "Do you have time Thursday?" }, // passes the prefilter, not an ask
  { id: 3, session_id: "c2", seq: 9, spoken_at: "2026-12-18T10:02:05Z", text: "I wish it could pull in   our calendar." },
  { id: 4, session_id: "c2", seq: 12, spoken_at: null, text: "Any plans to add Spanish?" }, // already flagged
];
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => st.auth) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/api/callerScopedDb", () => ({
  callerScopedDb: () => ({
    from: (table: string) => {
      const rec: Filter = { table, ops: [] };
      st.queries.push(rec);
      const q: Record<string, unknown> = {};
      for (const m of ["select", "in", "eq", "neq", "not", "gte", "order", "filter"]) q[m] = (...a: unknown[]) => (rec.ops.push([m, a]), q);
      q.limit = async (...a: unknown[]) => (rec.ops.push(["limit", a]), { data: CALLS, error: null });
      q.range = async (from: number) => {
        if (from > 0) return { data: [], error: null };
        if (table === "coaching_transcript_segments_current") return st.failLines ? { data: null, error: { message: "boom" } } : { data: LINES, error: null };
        if (table === "feature_requests") return st.missingFlags ? { data: null, error: { message: "PGRST205 feature_requests" } } : { data: [{ id: 1, session_id: "c2", seq: 12 }], error: null };
        return { data: [], error: null };
      };
      return q;
    },
  }),
}));
import { GET } from "../route";
const get = (q = "") => GET(new Request(`http://x/api${q}`) as never);

beforeEach(() => {
  st.auth = { userId: "u1", companyId: "co1" };
  st.failLines = false;
  st.missingFlags = false;
  st.queries = [];
});

describe("suggested feature requests", () => {
  it("returns unflagged customer asks, newest call first, timed from the recording", async () => {
    const j = await (await get()).json();
    expect(j).toMatchObject({ available: true, days: 90, calls: 2, more: false });
    expect(j.suggestions).toEqual([
      { sessionId: "c2", seq: 9, t: 120, text: "I wish it could pull in our calendar.", category: "wish", label: "Acme", startedAt: CALLS[0]!.started_at },
      { sessionId: "c1", seq: 4, t: 60, text: "Do you support single sign on?", category: "capability", label: "Birch", startedAt: CALLS[1]!.started_at },
    ]);
  });

  it("reads only customer lines through the prefilter, from sales calls in the window, bounded", async () => {
    await get("?days=365");
    const calls = st.queries.find((q) => q.table === "coaching_sessions")!;
    expect(calls.ops.some(([m, a]) => m === "neq" && a[0] === "status" && a[1] === "active")).toBe(true);
    expect(calls.ops.some(([m, a]) => m === "not" && a[0] === "session_kind")).toBe(true);
    const gte = calls.ops.find(([m]) => m === "gte")![1][1] as string;
    expect(Date.now() - Date.parse(gte)).toBeGreaterThan(364 * 86_400_000);
    expect(calls.ops.find(([m]) => m === "limit")![1][0]).toBe(300);
    const lines = st.queries.find((q) => q.table === "coaching_transcript_segments_current")!;
    expect(lines.ops).toContainEqual(["eq", ["speaker", "customer"]]);
    expect(lines.ops.some(([m, a]) => m === "filter" && a[1] === "imatch")).toBe(true);
  });

  it("treats a company without feature requests as nothing flagged", async () => {
    st.missingFlags = true;
    const j = await (await get()).json();
    expect(j.suggestions.map((s: { seq: number }) => s.seq)).toEqual([9, 12, 4]);
  });

  it("a failed read is a 500; signed out a 401", async () => {
    st.failLines = true;
    expect((await get()).status).toBe(500);
    st.auth = null;
    expect((await get()).status).toBe(401);
  });
});
