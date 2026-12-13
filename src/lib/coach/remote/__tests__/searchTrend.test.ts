import { describe, it, expect } from "vitest";
import { bucketTrend, searchTrend } from "../searchTrend";

describe("bucketTrend (C-CI-90)", () => {
  it("counts each week's calls and matches, oldest first; an empty week has no share, not zero", () => {
    const calls = [
      { id: "a", startedAt: "2026-11-30T10:00:00Z" }, // Mon of week 2026-11-30
      { id: "b", startedAt: "2026-12-02T10:00:00Z" },
      { id: "c", startedAt: "2026-12-10T10:00:00Z" }, // week 2026-12-07
      { id: "old", startedAt: "2026-11-01T10:00:00Z" }, // before the window: ignored
    ];
    const w = bucketTrend(calls, new Set(["a", "c", "old"]), "2026-11-23", 3);
    expect(w).toEqual([
      { week: "2026-11-23", calls: 0, matched: 0, share: null },
      { week: "2026-11-30", calls: 2, matched: 1, share: 0.5 },
      { week: "2026-12-07", calls: 1, matched: 1, share: 1 },
    ]);
  });
});

describe("searchTrend", () => {
  function fakeDb(calls: Array<{ id: string; started_at: string }>, hits: Array<{ session_id: string }>) {
    const seen: Array<{ table: string; op: string; args: unknown[] }> = [];
    const db = {
      from(table: string) {
        const q: Record<string, unknown> = {};
        for (const op of ["select", "in", "not", "gte", "order", "eq", "textSearch"]) q[op] = (...args: unknown[]) => (seen.push({ table, op, args }), q);
        q.range = async (f: number) => ({ data: f > 0 ? [] : table === "coaching_sessions" ? calls : hits, error: null });
        return q;
      },
    };
    return { db, seen };
  }

  it("reads the window's calls through the caller, matches with Search's rule and the speaker, and buckets", async () => {
    const { db, seen } = fakeDb([{ id: "s1", started_at: "2026-12-08T10:00:00Z" }, { id: "s2", started_at: "2026-12-09T10:00:00Z" }], [{ session_id: "s1" }, { session_id: "s1" }]);
    const w = await searchTrend(db as never, { q: "price", saidBy: "customer", weeks: 4, today: "2026-12-13" });
    expect(w).toHaveLength(4);
    expect(w[3]).toEqual({ week: "2026-12-07", calls: 2, matched: 1, share: 0.5 });
    expect(seen).toContainEqual({ table: "coaching_transcript_segments_current", op: "textSearch", args: ["text", "price", { config: "simple", type: "websearch" }] });
    expect(seen).toContainEqual({ table: "coaching_transcript_segments_current", op: "eq", args: ["speaker", "customer"] });
    expect(seen.find((s) => s.table === "coaching_sessions" && s.op === "gte")?.args).toEqual(["started_at", "2026-11-16T00:00:00Z"]);
  });

  it("reads no lines when the window has no calls", async () => {
    const { db, seen } = fakeDb([], []);
    const w = await searchTrend(db as never, { q: "price", weeks: 4, today: "2026-12-13" });
    expect(w.every((x) => x.calls === 0 && x.share === null)).toBe(true);
    expect(seen.some((s) => s.table === "coaching_transcript_segments_current")).toBe(false);
  });
});
