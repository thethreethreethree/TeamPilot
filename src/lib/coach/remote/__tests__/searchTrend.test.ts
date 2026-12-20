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

describe("bucketTrend: the company's weeks (2026-12-20)", () => {
  it("a Manila Monday-morning call is that Monday's week, and a Sunday-start company's weeks begin on Sunday", () => {
    // 2026-12-06T20:00Z is Monday 7 Dec 04:00 in Manila; in UTC it is still Sunday, the week of 30 Nov.
    const calls = [{ id: "a", startedAt: "2026-12-06T20:00:00Z" }];
    expect(bucketTrend(calls, new Set(), "2026-11-30", 2).map((w) => w.calls)).toEqual([1, 0]);
    expect(bucketTrend(calls, new Set(), "2026-11-30", 2, "Asia/Manila").map((w) => w.calls)).toEqual([0, 1]);
    const sun = bucketTrend([{ id: "b", startedAt: "2026-12-06T10:00:00Z" }], new Set(), "2026-11-29", 2, "UTC", 0);
    expect(sun.map((w) => [w.week, w.calls])).toEqual([["2026-11-29", 0], ["2026-12-06", 1]]);
  });
});

describe("searchTrend", () => {
  function fakeDb(calls: Array<{ id: string; started_at: string }>, hits: Array<{ session_id: string }>, untranscribed: string[] = [], rpcFails = false) {
    const seen: Array<{ table: string; op: string; args: unknown[] }> = [];
    const db = {
      // 0560: which calls have a transcript, as the caller.
      rpc: async (_fn: string, args: { p_ids: string[] }) => (rpcFails ? { data: null, error: { message: "boom" } } : { data: args.p_ids.filter((id) => !untranscribed.includes(id)), error: null }),
      from(table: string) {
        const q: Record<string, unknown> = {};
        for (const op of ["select", "in", "not", "gte", "order", "eq", "textSearch"]) q[op] = (...args: unknown[]) => (seen.push({ table, op, args }), q);
        q.range = async (f: number) => ({ data: f > 0 ? [] : table === "coaching_sessions" ? calls : hits, error: null });
        return q;
      },
    };
    return { db, seen };
  }

  it("starts the window at the company's first week day, from midnight in its time zone", async () => {
    const { db, seen } = fakeDb([], []);
    const w = await searchTrend(db as never, { q: "price", weeks: 4, today: "2026-12-13", timeZone: "Asia/Manila", weekStart: 0 });
    expect(w[0]!.week).toBe("2026-11-22"); // Sunday 13 Dec is its own week's first day; four weeks back
    expect(seen.find((x) => x.op === "gte")?.args).toEqual(["started_at", "2026-11-21T16:00:00.000Z"]);
  });

  it("reads the window's calls through the caller, matches with Search's rule and the speaker, and buckets", async () => {
    const { db, seen } = fakeDb([{ id: "s1", started_at: "2026-12-08T10:00:00Z" }, { id: "s2", started_at: "2026-12-09T10:00:00Z" }], [{ session_id: "s1" }, { session_id: "s1" }]);
    const w = await searchTrend(db as never, { q: "price", saidBy: "customer", weeks: 4, today: "2026-12-13" });
    expect(w).toHaveLength(4);
    expect(w[3]).toEqual({ week: "2026-12-07", calls: 2, matched: 1, share: 0.5 });
    expect(seen).toContainEqual({ table: "coaching_transcript_segments_current", op: "textSearch", args: ["text", "price", { config: "simple", type: "websearch" }] });
    expect(seen).toContainEqual({ table: "coaching_transcript_segments_current", op: "eq", args: ["speaker", "customer"] });
    expect(seen.find((s) => s.table === "coaching_sessions" && s.op === "gte")?.args).toEqual(["started_at", "2026-11-16T00:00:00.000Z"]);
  });

  it("reads no lines when the window has no calls", async () => {
    const { db, seen } = fakeDb([], []);
    const w = await searchTrend(db as never, { q: "price", weeks: 4, today: "2026-12-13" });
    expect(w.every((x) => x.calls === 0 && x.share === null)).toBe(true);
    expect(seen.some((s) => s.table === "coaching_transcript_segments_current")).toBe(false);
  });
  it("divides by the calls with a transcript only; a failed check throws, never a guessed share (review 2026-12-20)", async () => {
    const calls = [{ id: "s1", started_at: "2026-12-08T10:00:00Z" }, { id: "s2", started_at: "2026-12-09T10:00:00Z" }, { id: "silent", started_at: "2026-12-10T10:00:00Z" }, { id: "failed", started_at: "2026-12-11T10:00:00Z" }];
    const { db } = fakeDb(calls, [{ session_id: "s1" }], ["silent", "failed"]);
    const w = await searchTrend(db as never, { q: "price", weeks: 4, today: "2026-12-13" });
    expect(w[3]).toEqual({ week: "2026-12-07", calls: 2, matched: 1, share: 0.5 }); // not 1 of 4
    await expect(searchTrend(fakeDb(calls, [], [], true).db as never, { q: "price", weeks: 4, today: "2026-12-13" })).rejects.toThrow();
  });
});
