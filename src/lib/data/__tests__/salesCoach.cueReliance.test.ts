import { beforeEach, describe, expect, it, vi } from "vitest";
import { makeSupabaseClient } from "./_supabaseMock";

/**
 * getCueRelianceSeries is the §3.5 "training wheels come off" signal: cue count
 * per ended/reviewed session, oldest -> newest, so the consuming surface can
 * show whether a rep needs FEWER live cues over time. Pins the chronological
 * series + the empty case. Post-N+1-fix (2026-07-06): cues are fetched in ONE
 * `.in(sessionIds)` query and counted in memory, so the mock returns all cue
 * rows at once (each with its session_id), not a per-session count sequence.
 */
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));

import { createClient } from "@/lib/supabase/server";
import { getCueRelianceSeries } from "../salesCoach";

describe("getCueRelianceSeries (DB-mock)", () => {
  let calls: Array<[string, unknown[]]>;
  beforeEach(() => {
    calls = [];
  });

  it("builds a chronological per-session cue-count series (a downward trend)", async () => {
    // The database answers newest first (the latest N); the series is oldest → newest.
    const sessions = {
      data: [
        { id: "s3", started_at: "2026-07-03T00:00:00Z" },
        { id: "s2", started_at: "2026-07-02T00:00:00Z" },
        { id: "s1", started_at: "2026-07-01T00:00:00Z" },
      ],
    };
    // All cue rows in ONE query: s1 has 4, s2 has 2, s3 has 0 (reliance dropping).
    const coaching_cues = {
      data: [
        { session_id: "s1" },
        { session_id: "s1" },
        { session_id: "s1" },
        { session_id: "s1" },
        { session_id: "s2" },
        { session_id: "s2" },
      ],
    };

    vi.mocked(createClient).mockResolvedValue(
      makeSupabaseClient({ coaching_sessions: sessions, coaching_cues }, calls) as never
    );

    const series = await getCueRelianceSeries("agent-1", 30);

    // Scoped to the agent + only ended/reviewed sessions.
    expect(calls.some(([m, a]) => m === "eq" && a[0] === "agent_id" && a[1] === "agent-1")).toBe(true);
    // 2026-12-10: the LATEST sessions — ascending + limit took the rep's first 30 forever.
    expect(
      calls.some(([m, a]) => m === "order" && a[0] === "started_at" && (a[1] as { ascending: boolean }).ascending === false),
    ).toBe(true);

    expect(series).toEqual([
      { sessionId: "s1", startedAt: "2026-07-01T00:00:00Z", cueCount: 4 },
      { sessionId: "s2", startedAt: "2026-07-02T00:00:00Z", cueCount: 2 },
      { sessionId: "s3", startedAt: "2026-07-03T00:00:00Z", cueCount: 0 },
    ]);
  });

  it("returns [] when the rep has no ended/reviewed sessions", async () => {
    vi.mocked(createClient).mockResolvedValue(
      makeSupabaseClient({ coaching_sessions: { data: [] } }, calls) as never
    );
    expect(await getCueRelianceSeries("agent-1")).toEqual([]);
  });

  // 2026-12-10: max_rows (1000) caps any request, whatever its .limit(); a rep's 30 sessions can carry more cues.
  it("counts every cue past the 1,000-row page", async () => {
    const sessionsDesc = [{ id: "s2", started_at: "2026-07-02T00:00:00Z" }, { id: "s1", started_at: "2026-07-01T00:00:00Z" }];
    const cues = [
      ...Array.from({ length: 900 }, (_, i) => ({ id: `a${String(i).padStart(4, "0")}`, session_id: "s1" })),
      ...Array.from({ length: 400 }, (_, i) => ({ id: `b${String(i).padStart(4, "0")}`, session_id: "s2" })),
    ];
    const builder = (table: string) => {
      let window: [number, number] | null = null;
      const b: Record<string, unknown> = {};
      for (const m of ["select", "eq", "in", "order", "limit"]) b[m] = () => b;
      b.range = (f: number, t: number) => ((window = [f, t]), b);
      b.then = (res: (v: unknown) => unknown) => {
        if (table === "coaching_sessions") return Promise.resolve({ data: sessionsDesc, error: null }).then(res);
        const [f, t] = window ?? [0, 999];
        return Promise.resolve({ data: cues.slice(f, Math.min(t + 1, f + 1000)), error: null }).then(res);
      };
      return b;
    };
    vi.mocked(createClient).mockResolvedValue({ from: builder } as never);
    const series = await getCueRelianceSeries("agent-1", 30);
    expect(series.map((p) => p.cueCount)).toEqual([900, 400]);
  });

  // Review 2026-12-14: a failed read is not "no sessions" and not "zero cues" — a false falling trend.
  it("throws when the sessions read fails, instead of returning an empty series", async () => {
    vi.mocked(createClient).mockResolvedValue(
      makeSupabaseClient({ coaching_sessions: { data: null, error: { message: "timeout" } } }, calls) as never
    );
    await expect(getCueRelianceSeries("agent-1")).rejects.toThrow(/cue-reliance sessions/);
  });
  it("throws when the cue read fails, instead of drawing every session at zero cues", async () => {
    vi.mocked(createClient).mockResolvedValue(
      makeSupabaseClient(
        {
          coaching_sessions: { data: [{ id: "s1", started_at: "2026-07-01T00:00:00Z" }] },
          coaching_cues: { data: null, error: { message: "timeout" } },
        },
        calls
      ) as never
    );
    await expect(getCueRelianceSeries("agent-1")).rejects.toThrow();
  });
});
