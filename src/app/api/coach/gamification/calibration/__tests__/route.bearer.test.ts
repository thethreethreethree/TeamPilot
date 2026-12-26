import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * calibration — the mobile Bearer path for the MANAGER gate. requireManager(req) resolves identity via
 * resolveApiAuth (cookie OR Bearer); a mobile manager (Bearer, isAdmin) must pass the gate and get the report. This
 * is a DISTINCT auth path from my-points (manager gate + admin reads, not an owner caller-scoped read), so it earns
 * its own test. resolveApiAuth is stubbed to a Bearer-authenticated manager; the admin client is faked per-table.
 */
// 0337: no call is hidden in these tests (the hide's own rules are tested in hidePhrases.test.ts).
vi.mock("@/lib/coach/remote/hidePhrases", () => ({ hiddenFrom: vi.fn(async () => new Set()), hiddenInCompanyFrom: vi.fn(async () => new Set()) }));
vi.mock("@/lib/api/treeAccess", () => ({
  // RSS Phase 0 step 8: pass-through here (not on the tree); the tree refusal has its own cases.
  treeAllowsRep: vi.fn(async () => true),
  treeFilterReps: vi.fn(async (_req: unknown, ids: readonly string[]) => [...ids]),
  treeFilterRepsChecked: vi.fn(async (_req: unknown, ids: readonly string[]) => [...ids]),
}));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));

import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { createAdminClient } from "@/lib/supabase/admin";
import { GET } from "../route";

const bearerReq = () =>
  new Request("http://localhost/api/coach/gamification/calibration", { headers: { authorization: "Bearer tok" } }) as never;

/** Per-table thenable builder (mirrors the calibration route test's admin fake). */
function setTables(tables: Record<string, unknown>) {
  (createAdminClient as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
    from(table: string) {
      const result = tables[table] ?? { data: null, error: null };
      const b: Record<string, unknown> = {};
      for (const m of ["select", "eq", "in", "order", "limit", "maybeSingle"]) b[m] = () => b;
      b.then = (res: (v: unknown) => unknown) => res(result);
      b.range = (f: number) => (f > 0 ? Promise.resolve({ data: [], error: null }) : b); // paged reads (2026-11-26)
      return b;
    },
  });
}

beforeEach(() => vi.clearAllMocks());

describe("calibration — mobile Bearer path (manager gate)", () => {
  it("a Bearer-authenticated manager passes the gate and gets the report", async () => {
    (resolveApiAuth as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({ userId: "mgr", companyId: "c1", role: "CEO", isAdmin: true });
    setTables({
      after_pitch_summaries: { data: [{ session_id: "s1", payload: { scores: [{ key: "opener", score: 8 }] } }] },
      gamification_calibration: { data: [] },
      coaching_transcript_segments: { data: [] },
      coaching_sessions: { data: [{ id: "s1", agent_id: "r1" }] },
    });
    const res = await GET(bearerReq());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.pool).toBe(1);
    expect(body.scored).toBe(0);
  });

  it("403 when the Bearer caller is neither admin nor a sales_coach manager", async () => {
    (resolveApiAuth as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({ userId: "u1", companyId: "c1", role: "member", isAdmin: false });
    setTables({ profiles: { data: { sales_coach_role: "member" } } });
    expect((await GET(bearerReq())).status).toBe(403);
  });

  // Review round 48: signed out is told so (401), never "Managers only."
  it("401 Not authenticated. when the Bearer token does not authenticate", async () => {
    (resolveApiAuth as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(null);
    setTables({});
    const res = await GET(bearerReq());
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "Not authenticated." });
  });
});
