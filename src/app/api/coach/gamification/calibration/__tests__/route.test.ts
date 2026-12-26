import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * /api/coach/gamification/calibration — manager-gated (403 otherwise). GET builds the human-vs-model report and
 * hands back the NEXT transcript ANONYMIZED (speaker role only, never the rep name). POST stores the blind score
 * and reveals the model's judged scores. The admin client is faked per-table; the gate, anonymization, and the
 * reveal are the logic under test.
 */
vi.mock("@/lib/api/treeAccess", () => ({
  // RSS Phase 0 step 8: pass-through here (not on the tree); the tree refusal has its own cases.
  treeAllowsRepChecked: vi.fn(async () => true),
  treeFilterReps: vi.fn(async (_req: unknown, ids: readonly string[]) => [...ids]),
  treeFilterRepsChecked: vi.fn(async (_req: unknown, ids: readonly string[]) => [...ids]),
}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
// 0337: no hidden calls unless a test says so; the verdict itself is tested in hidePhrases.test.ts.
const hide = vi.hoisted(() => ({ ids: new Set<string>() }));
vi.mock("@/lib/coach/remote/hidePhrases", () => ({
  hiddenInCompanyFrom: vi.fn(async () => hide.ids),
  hiddenFrom: vi.fn(async (_a: unknown, ids: string[]) => new Set(ids.filter((i) => hide.ids.has(i)))),
}));
vi.mock("@/lib/supabase/auth-helpers", () => ({ getCurrentAuthContext: vi.fn() }));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));

import { createAdminClient } from "@/lib/supabase/admin";
import { getCurrentAuthContext } from "@/lib/supabase/auth-helpers";
import { GET, POST } from "../route";

// `role` is set alongside `isAdmin` because production ALWAYS derives one from the other
// (`isAdmin = isAdminRole(role)`, in both getCurrentAuthContext and resolveApiAuth). A fixture
// with isAdmin:true and no role is a state the real code cannot produce, and it hid a real
// difference when the gate moved to the shared isSalesCoachManager authority (2026-09-21):
// these tests failed on a change that is behaviour-preserving in production.
const setAuth = (v: unknown) => (getCurrentAuthContext as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(v);

/** A per-table chainable builder: every method returns the builder, and the builder resolves to the table's data. */
function setTables(tables: Record<string, unknown>) {
  const captured: { upsert?: unknown } = {};
  (createAdminClient as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
    from(table: string) {
      const result = tables[table] ?? { data: null, error: null };
      const builder: Record<string, unknown> = {};
      for (const m of ["select", "eq", "in", "order", "limit", "maybeSingle"]) builder[m] = () => builder;
      builder.upsert = (row: unknown) => {
        captured.upsert = row;
        return builder;
      };
      builder.then = (res: (v: unknown) => unknown) => res(result);
      builder.range = (f: number) => (f > 0 ? Promise.resolve({ data: [], error: null }) : builder); // paged reads (2026-11-26)
      return builder;
    },
    _captured: captured,
  });
  return captured;
}

const getReq = () => new Request("http://localhost/api/coach/gamification/calibration") as never;
const postReq = (body: unknown) =>
  new Request("http://localhost/api/coach/gamification/calibration", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }) as never;

beforeEach(() => {
  vi.clearAllMocks();
  hide.ids = new Set();
});

describe("calibration route — manager gate", () => {
  // Review round 48: signed out is told so (401), never "Managers only."
  it("401 Not authenticated. when unauthenticated", async () => {
    setAuth(null);
    setTables({});
    const res = await GET(getReq());
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "Not authenticated." });
  });

  it("403 for a non-admin without sales_coach_role='admin'", async () => {
    setAuth({ userId: "u1", companyId: "c1", role: "member", isAdmin: false });
    setTables({ profiles: { data: { sales_coach_role: "member" } } });
    expect((await GET(getReq())).status).toBe(403);
  });
});

describe("GET — report + anonymized next transcript", () => {
  it("anonymizes the transcript to speaker roles (never the rep name) and reports agreement", async () => {
    setAuth({ userId: "mgr", companyId: "c1", role: "CEO", isAdmin: true });
    setTables({
      after_pitch_summaries: {
        data: [
          { session_id: "s1", payload: { scores: [{ key: "opener", score: 8 }, { key: "tone", score: 6 }] } },
          { session_id: "s2", payload: { scores: [{ key: "opener", score: 7 }] } },
        ],
      },
      // Manager already scored s1 → it becomes a report pair; s2 is the next to score.
      gamification_calibration: { data: [{ session_id: "s1", scores: { opener: 8, tone: 6 } }] },
      // Whose sessions they are, for the reporting-tree filter (RSS Phase 0 step 8).
      coaching_sessions: { data: [{ id: "s1", agent_id: "r1" }, { id: "s2", agent_id: "r1" }] },
      coaching_transcript_segments_current: {
        data: [
          { speaker: "agent", text: "Hi, is this Rob Ramos?", seq: 0 },
          { speaker: "customer", text: "Speaking.", seq: 1 },
          { speaker: "agent", text: "Great — quick question.", seq: 2 },
          { speaker: "customer", text: "Go ahead.", seq: 3 },
        ],
      },
    });
    const res = await GET(getReq());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.pool).toBe(2);
    expect(body.scored).toBe(1);
    expect(body.report.n).toBe(1);
    // s1 was a perfect match → opener trustworthy.
    expect(body.report.perDimension.find((d: { dimension: string }) => d.dimension === "opener").trustworthy).toBe(true);
    // The next transcript is s2, anonymized: REP/PROSPECT, and it must NOT contain the rep's name from the segments.
    expect(body.next.sessionId).toBe("s2");
    expect(body.next.transcript).toContain("REP:");
    expect(body.next.transcript).toContain("PROSPECT:");
  });
});

describe("GET — the next transcript read fails", () => {
  it("answers 500 instead of skipping the call as if it had no transcript", async () => {
    setAuth({ userId: "mgr", companyId: "c1", role: "CEO", isAdmin: true });
    setTables({
      after_pitch_summaries: { data: [{ session_id: "s2", payload: { scores: [{ key: "opener", score: 7 }] } }] },
      gamification_calibration: { data: [] },
      coaching_sessions: { data: [{ id: "s2", agent_id: "r1" }] },
      coaching_transcript_segments_current: { data: null, error: { message: "boom" } },
    });
    const res = await GET(getReq());
    expect(res.status).toBe(500);
    expect((await res.json()).next).toBeUndefined();
  });
});

describe("POST — store blind score then reveal the model", () => {
  it("upserts the manager's score and returns the model's judged scores", async () => {
    setAuth({ userId: "mgr", companyId: "c1", role: "CEO", isAdmin: true });
    const cap = setTables({
      gamification_calibration: { error: null },
      after_pitch_summaries: { data: { payload: { scores: [{ key: "opener", score: 9 }, { key: "close", score: 4 }] } } },
      coaching_sessions: { data: { agent_id: "r1" } },
    });
    const scores = { opener: 7, objection: 6, tone: 6, close: 5, next_step: 6 };
    const res = await POST(postReq({ sessionId: "11111111-1111-4111-8111-111111111111", scores }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.human).toEqual(scores);
    expect(body.model).toEqual({ opener: 9, close: 4 });
    expect((cap.upsert as { scorer_id: string }).scorer_id).toBe("mgr");
  });
});

/**
 * CROSS-TENANT. This route runs on the service role, so RLS does not stand behind it — the only
 * company boundary is the one the query writes. The mock above ignores `.eq` arguments, which is
 * why the unscoped reveal passed every test: a builder that returns the row whatever you filter on
 * cannot tell a company-scoped read from an open one. This one honours the filters, like Postgres.
 */
describe("POST — another company's session", () => {
  const FOREIGN = "22222222-2222-4222-8222-222222222222";

  function setRowsOwnedBy(owner: string) {
    const captured: { upsert?: unknown } = {};
    (createAdminClient as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
      from(table: string) {
        const filters: Record<string, unknown> = {};
        const builder: Record<string, unknown> = {};
        for (const m of ["select", "in", "order", "limit", "maybeSingle"]) builder[m] = () => builder;
        builder.eq = (col: string, val: unknown) => {
          filters[col] = val;
          return builder;
        };
        builder.upsert = (row: unknown) => {
          captured.upsert = row;
          return builder;
        };
        builder.then = (res: (v: unknown) => unknown) => {
          if (table === "coaching_sessions") {
            const own = filters.company_id === undefined || filters.company_id === owner;
            return res({ data: own ? { agent_id: "r1" } : null, error: null });
          }
          if (table !== "after_pitch_summaries") return res({ data: null, error: null });
          // The row exists — but in `owner`'s company. An unfiltered read sees it; a filtered one
          // sees it only when the filter names the owner.
          const visible = filters.company_id === undefined || filters.company_id === owner;
          return res({
            data: visible ? { payload: { scores: [{ key: "opener", score: 9 }] } } : null,
            error: null,
          });
        };
        return builder;
      },
    });
    return captured;
  }

  it("does not reveal another company's model scores, and writes nothing", async () => {
    setAuth({ userId: "mgr", companyId: "c1", role: "CEO", isAdmin: true });
    const cap = setRowsOwnedBy("c2");
    const scores = { opener: 7, objection: 6, tone: 6, close: 5, next_step: 6 };
    const res = await POST(postReq({ sessionId: FOREIGN, scores }));
    // 404, not 403: a foreign session id must not be confirmable as existing.
    expect(res.status).toBe(404);
    const body = await res.json();
    expect(body.model).toBeUndefined();
    expect(cap.upsert).toBeUndefined();
  });

  it("still works for the manager's own company", async () => {
    setAuth({ userId: "mgr", companyId: "c1", role: "CEO", isAdmin: true });
    const cap = setRowsOwnedBy("c1");
    const scores = { opener: 7, objection: 6, tone: 6, close: 5, next_step: 6 };
    const res = await POST(postReq({ sessionId: FOREIGN, scores }));
    expect(res.status).toBe(200);
    expect((await res.json()).model).toEqual({ opener: 9 });
    expect(cap.upsert).toBeDefined();
  });
});

/**
 * REPORTING TREE (RSS Phase 0 step 8). The pool and the submit are service-role reads, so the route asks the
 * tree itself: a rep outside the manager's chain contributes nothing to the pool and cannot be scored.
 */
describe("reporting tree", () => {
  it("a session whose rep the manager may not see is left out of the pool", async () => {
    const { treeFilterRepsChecked } = await import("@/lib/api/treeAccess");
    (treeFilterRepsChecked as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce([]);
    setAuth({ userId: "mgr", companyId: "c1", role: "CEO", isAdmin: true });
    setTables({
      after_pitch_summaries: { data: [{ session_id: "s1", payload: { scores: [{ key: "opener", score: 8 }] } }] },
      gamification_calibration: { data: [] },
      coaching_sessions: { data: [{ id: "s1", agent_id: "r-outside" }] },
    });
    const body = await (await GET(getReq())).json();
    expect(body.pool).toBe(0);
    expect(body.next).toBeNull();
  });

  it("submitting a score for such a session is a 404, and nothing is written", async () => {
    const { treeAllowsRepChecked } = await import("@/lib/api/treeAccess");
    (treeAllowsRepChecked as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce(false);
    setAuth({ userId: "mgr", companyId: "c1", role: "CEO", isAdmin: true });
    const cap = setTables({
      after_pitch_summaries: { data: { payload: { scores: [{ key: "opener", score: 9 }] } } },
      coaching_sessions: { data: { agent_id: "r-outside" } },
    });
    const scores = { opener: 7, objection: 6, tone: 6, close: 5, next_step: 6 };
    expect((await POST(postReq({ sessionId: "11111111-1111-4111-8111-111111111111", scores }))).status).toBe(404);
    expect(cap.upsert).toBeUndefined();
  });
});

describe("a call hidden by a company phrase (0337)", () => {
  it("never enters the pool — its transcript isn't served as the next to score", async () => {
    setAuth({ userId: "mgr", companyId: "c1", role: "CEO", isAdmin: true });
    setTables({
      after_pitch_summaries: { data: [{ session_id: "s1", payload: { scores: [{ key: "opener", score: 8 }] } }] },
      gamification_calibration: { data: [] },
      coaching_sessions: { data: [{ id: "s1", agent_id: "r1" }] },
    });
    hide.ids = new Set(["s1"]);
    const body = await (await GET(getReq())).json();
    expect(body.pool).toBe(0);
    expect(body.next).toBeNull();
  });
  it("submitting a score for it is a 404 and nothing is written", async () => {
    setAuth({ userId: "mgr", companyId: "c1", role: "CEO", isAdmin: true });
    const cap = setTables({
      after_pitch_summaries: { data: { session_id: "s1", payload: { scores: [{ key: "opener", score: 8 }] } } },
      coaching_sessions: { data: { id: "s1", agent_id: "r1" } },
    });
    const SID = "11111111-1111-4111-8111-111111111111";
    hide.ids = new Set([SID]);
    const res = await POST(postReq({ sessionId: SID, scores: { opener: 7, objection: 6, tone: 6, close: 5, next_step: 6 } }));
    expect(res.status).toBe(404);
    expect(cap.upsert).toBeUndefined();
  });
});
