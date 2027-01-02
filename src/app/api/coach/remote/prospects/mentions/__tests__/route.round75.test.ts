import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Cross-exam round 75, kept as the fix's test (0a73d87f5 claimed "an erased call no longer counts as a call where nothing was said"). FAILS on
 * 0a73d87f5. rss_erase_sessions keeps the call's session_interaction_stats row and its remote_prospect_calls link and
 * deletes its tracker_hits (local DB run: xr75/erased-keeps-stats-link.sql). This route takes "has a stats row" as
 * "analysed, could have a mention", so a closed deal whose call was erased is compared as "not mentioned" (withCalls
 * without mentions), and on the deal board (status=all) it reads as "doesn't mention" every tracker.
 */
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => ({ userId: "rep1", companyId: "co1" })) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
const st = vi.hoisted(() => ({ tables: {} as Record<string, unknown[]> }));
vi.mock("@/lib/api/callerScopedDb", () => ({
  callerScopedDb: () => ({
    from: (t: string) => {
      const q: Record<string, unknown> = {};
      let keep: (r: { erased_at?: unknown }) => boolean = () => true;
      for (const m of ["select", "in", "order", "eq"]) q[m] = () => q;
      // A fix may read the calls with .is("erased_at", null) or the erased ones with .not("erased_at", "is", null).
      q.is = (col: string, v: unknown) => (col === "erased_at" && v === null && (keep = (r) => r.erased_at == null), q);
      q.not = (col: string, op: string, v: unknown) => (col === "erased_at" && op === "is" && v === null && (keep = (r) => r.erased_at != null), q);
      const res = () => ({ data: (st.tables[t] ?? []).filter((r) => keep(r as { erased_at?: unknown })), error: null });
      q.range = async (from: number) => (from > 0 ? { data: [], error: null } : res());
      q.then = (r: (v: unknown) => unknown) => r(res());
      return q;
    },
  }),
}));
vi.mock("@/lib/coach/remote/prospects", () => ({ listProspects: vi.fn(async () => [{ id: "p-won", status: "won" }, { id: "p-lost", status: "lost" }]) }));

import { GET } from "../route";

beforeEach(() => {
  st.tables = {
    coaching_sessions: [{ id: "s1", erased_at: null }, { id: "s2", erased_at: "2027-01-02T00:00:00Z" }],
    remote_prospect_calls: [{ id: 1, prospect_id: "p-won", session_id: "s1" }, { id: 2, prospect_id: "p-lost", session_id: "s2" }],
    // The erasure keeps s2's stats row ...
    session_interaction_stats: [{ session_id: "s1", transcript_version: 1 }, { session_id: "s2", transcript_version: 1 }],
    // ... and deletes its hits (s2 had "Pricing" before the erasure).
    tracker_hits: [{ id: 1, session_id: "s1", tracker_id: "t-price", transcript_version: 1 }],
    keyword_trackers: [{ id: "t-price", name: "Pricing" }],
  };
});

describe("round 75: prospects/mentions after an erasure", () => {
  it("a deal whose only call was erased is not compared as 'not mentioned'", async () => {
    const j = await (await GET(new Request("http://t/x") as never)).json();
    expect(j.mentions).toEqual({ "p-won": ["Pricing"] });
    // 0a73d87f5: withCalls = ["p-won", "p-lost"] — the lost deal counts in the "no mention" group of the comparison.
    expect(j.withCalls).toEqual(["p-won"]);
  });
});
