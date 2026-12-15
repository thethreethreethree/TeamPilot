import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * The team trend (2026-12-15): each recent session's cue count comes from ONE paged read of those sessions' cues,
 * counted per session. A failed read answers degraded — it used to draw that session's bar as 0 cues.
 */
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
const nonSales = vi.hoisted(() => ({ result: [] as string[] | null }));
vi.mock("@/lib/coach/v5/nonSalesSubjects", () => ({ nonSalesSubjects: async () => nonSales.result, subjectsNotIn: () => "(\"sales_session:none\")" }));
vi.mock("@/lib/api/treeAccess", () => ({ treeFilterRepsChecked: async (_r: unknown, ids: string[]) => ids }));

import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { GET } from "../route";

const MANAGER = { role: "admin", company_id: "co1", sales_coach_role: null };
let tables: Record<string, unknown[]>;
let cueError: { message: string } | null;
let cueReads: number;

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  cueError = null;
  nonSales.result = [];
  cueReads = 0;
  (createClient as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
    auth: { getUser: async () => ({ data: { user: { id: "boss" } } }) },
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: MANAGER }) }) }) }),
  });
  (createAdminClient as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
    from: (table: string) => {
      const chain: Record<string, unknown> = {};
      let ranged = false;
      let from = 0;
      let to = 0;
      for (const m of ["select", "gte", "lt", "in", "order", "limit", "eq", "not"]) chain[m] = () => chain;
      chain.range = (f: number, t: number) => { ranged = true; from = f; to = t; return chain; };
      chain.then = (resolve: (v: unknown) => unknown) => {
        const rows = tables[table] ?? [];
        if (table === "coaching_cues" && ranged) {
          cueReads++;
          return resolve(cueError ? { data: null, error: cueError } : { data: rows.slice(from, to + 1), error: null });
        }
        return resolve({ data: rows, count: rows.length, error: null });
      };
      return chain;
    },
  });
});

const sess = (id: string, day: number) => ({ id, status: "ended", started_at: `2026-12-${String(day).padStart(2, "0")}T10:00:00Z`, agent_id: "r1" });

describe("team trend", () => {
  it("counts each session's cues from one paged read, oldest first", async () => {
    tables = {
      profiles: [{ id: "r1", status: "active" }],
      coaching_sessions: [sess("s2", 12), sess("s1", 10)],
      coaching_cues: [
        ...Array.from({ length: 1200 }, (_, i) => ({ id: `a${i}`, session_id: "s1" })),
        { id: "b1", session_id: "s2" },
        { id: "b2", session_id: "s2" },
      ],
    };
    const res = await GET(new Request("http://x/api/coach/sales-session/team-analytics"));
    const j = await res.json();
    expect(j.series.map((p: { sessionId: string; cueCount: number }) => [p.sessionId, p.cueCount])).toEqual([["s1", 1200], ["s2", 2]]);
    expect(cueReads).toBe(2); // 1202 rows: two pages, not one query per session
  });
  it("a failed cue read answers degraded, not a bar of 0", async () => {
    tables = { profiles: [{ id: "r1", status: "active" }], coaching_sessions: [sess("s1", 10)], coaching_cues: [] };
    cueError = { message: "boom" };
    const j = await (await GET(new Request("http://x/api/coach/sales-session/team-analytics"))).json();
    expect(j).toEqual({ degraded: true });
  });
  it("a failed meeting lookup marks the page degraded instead of counting reviews written on meetings (review 2026-12-15)", async () => {
    nonSales.result = null;
    tables = { profiles: [{ id: "r1", status: "active" }], coaching_sessions: [sess("s1", 10)], coaching_cues: [], events: [{ id: "e1" }] };
    const j = await (await GET(new Request("http://x/api/coach/sales-session/team-analytics"))).json();
    expect(j.degraded).toBe(true);
  });
});
