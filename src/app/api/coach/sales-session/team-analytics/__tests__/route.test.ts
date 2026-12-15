import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * GET /api/coach/sales-session/team-analytics — the manager team dashboard (aggregate-only; the only per-person
 * number is a COUNT of active coaches, no per-person private data). Routine surface-completion coverage of its
 * gate: 403 a rep, and the admin-client aggregation is company-scoped. isSalesCoachManager is the real predicate.
 */
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
const treeFilter = vi.fn(async (_req: unknown, ids: string[]) => ids as string[] | null);
vi.mock("@/lib/api/treeAccess", () => ({ treeFilterRepsChecked: (r: unknown, ids: string[]) => treeFilter(r, ids) }));

import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { GET } from "../route";

const setCaller = (userId: string | null, profile: unknown) =>
  (createClient as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
    auth: { getUser: async () => ({ data: { user: userId ? { id: userId } : null } }) },
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: profile }) }) }) }),
  });

let eqCalls: Array<{ col: string; val: unknown }>;
let inCalls: Array<{ col: string; val: unknown }>;
let profileRows: unknown[] = [];
const mockAdmin = () =>
  (createAdminClient as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
    from: () => {
      const chain: Record<string, unknown> = {};
      chain.select = () => chain;
      chain.gte = () => chain;
      chain.lt = () => chain;
      chain.in = (col: string, val: unknown) => {
        inCalls.push({ col, val });
        return chain;
      };
      chain.order = () => chain;
      chain.limit = () => chain;
      chain.range = () => chain; // the people read is paged to the end (2026-12-15)
      chain.not = () => chain;
      chain.eq = (col: string, val: unknown) => {
        eqCalls.push({ col, val });
        return chain;
      };
      // resolves for both data queries and count/head queries
      chain.then = (resolve: (v: unknown) => unknown) => resolve({ data: profileRows, count: 0, error: null });
      return chain;
    },
  });

const req = new Request("http://x/api/coach/sales-session/team-analytics");
const REP = { role: "member", company_id: "co1", sales_coach_role: null };
const MANAGER = { role: "admin", company_id: "co1", sales_coach_role: null };

beforeEach(() => {
  vi.clearAllMocks();
  eqCalls = [];
  inCalls = [];
  profileRows = [];
  treeFilter.mockImplementation(async (_r, ids) => ids);
  mockAdmin();
});

describe("GET /team-analytics — manager gate", () => {
  it("401 unauthenticated", async () => {
    setCaller(null, null);
    expect((await GET(req)).status).toBe(401);
  });

  it("403 for a rep (managers only)", async () => {
    setCaller("rep1", REP);
    expect((await GET(req)).status).toBe(403);
    expect(createAdminClient).not.toHaveBeenCalled();
  });

  it("200 for a manager, aggregation company-scoped", async () => {
    setCaller("boss", MANAGER);
    expect((await GET(req)).status).toBe(200);
    expect(eqCalls).toContainEqual({ col: "company_id", val: "co1" });
  });

describe("GET /team-analytics — reporting-tree scope (review 2026-12-14)", () => {
  it("counts only the reps the tree allows (removed members out), and cues only for in-person calls", async () => {
    setCaller("boss", MANAGER);
    profileRows = [{ id: "r1", status: "active" }, { id: "r2", status: "active" }, { id: "gone", status: "removed" }];
    treeFilter.mockImplementation(async () => ["r1"]);
    expect((await GET(req)).status).toBe(200);
    expect(treeFilter).toHaveBeenCalledWith(req, ["r1", "r2"]);
    expect(inCalls).toContainEqual({ col: "agent_id", val: ["r1"] });
    expect(inCalls).toContainEqual({ col: "coaching_sessions.agent_id", val: ["r1"] });
    expect(inCalls.some((c) => c.col === "coaching_sessions.context")).toBe(true);
  });
  it("a company of 450 reps is read 100 ids a request, never one long filter (2026-12-15)", async () => {
    setCaller("boss", MANAGER);
    profileRows = Array.from({ length: 450 }, (_, i) => ({ id: `r${i}`, status: "active" }));
    expect((await GET(req)).status).toBe(200);
    const idLists = inCalls.filter((c) => c.col === "agent_id" || c.col === "actor" || c.col === "coaching_sessions.agent_id");
    expect(idLists.length).toBeGreaterThan(0);
    expect(Math.max(...idLists.map((c) => (c.val as string[]).length))).toBeLessThanOrEqual(100);
  });
  it("503 when the tree cannot be checked — never whole-company numbers", async () => {
    setCaller("boss", MANAGER);
    treeFilter.mockImplementation(async () => null);
    expect((await GET(req)).status).toBe(503);
  });
});
});
