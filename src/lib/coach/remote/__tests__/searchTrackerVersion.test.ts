import { describe, it, expect, vi } from "vitest";
import { runCallSearch } from "../search";

/**
 * The tracker filter (2026-12-15) matches a call only by hits on its CURRENT transcript version. A trimmed or
 * corrected call keeps its old version's hits, and the search used to list it for a tracker its words no longer say.
 */
function fakeDb(tables: Record<string, Array<Record<string, unknown>>>, failing: string[] = []) {
  return {
    from: (t: string) => {
      const eqs: Array<[string, unknown]> = [];
      const ins: Array<[string, unknown[]]> = [];
      const b: Record<string, unknown> = {};
      for (const m of ["select", "order", "limit", "not", "gte", "lte", "range"]) b[m] = () => b;
      b.eq = (k: string, v: unknown) => (eqs.push([k, v]), b);
      b.in = (k: string, v: unknown[]) => (ins.push([k, v]), b);
      b.then = (res: (v: unknown) => unknown) => {
        if (failing.includes(t)) return res({ data: null, error: { message: "boom" } });
        const rows = (tables[t] ?? []).filter((r) => eqs.every(([k, v]) => r[k] === undefined || r[k] === v) && ins.every(([k, v]) => r[k] === undefined || v.includes(r[k])));
        return res({ data: rows, error: null });
      };
      return b;
    },
  } as never;
}

const SESSIONS = [
  { id: "kept", agent_id: "r1", context: "phone", client_label: null, started_at: "2026-12-10T10:00:00Z", outcome: null },
  { id: "repaired", agent_id: "r1", context: "phone", client_label: null, started_at: "2026-12-09T10:00:00Z", outcome: null },
];

describe("call search — tracker filter on the current transcript", () => {
  it("drops a call whose only hits are on an older transcript version", async () => {
    const db = fakeDb({
      tracker_hits: [
        { tracker_id: "t1", session_id: "kept", transcript_version: 2 },
        { tracker_id: "t1", session_id: "repaired", transcript_version: 1 },
      ],
      coaching_transcript_segments_current: [
        { session_id: "kept", version: 2 },
        { session_id: "repaired", version: 2 },
      ],
      coaching_sessions: SESSIONS,
      profiles: [{ id: "r1", full_name: "Rae" }],
    });
    const r = await runCallSearch(db, { trackerId: "t1" });
    expect(r.ok && r.rows.map((x) => x.sessionId)).toEqual(["kept"]);
  });

  it("a version-1 hit with no stored version still counts on a version-1 call", async () => {
    const db = fakeDb({
      tracker_hits: [{ tracker_id: "t1", session_id: "kept", transcript_version: null }],
      coaching_transcript_segments_current: [{ session_id: "kept", version: 1 }],
      coaching_sessions: SESSIONS,
      profiles: [{ id: "r1", full_name: "Rae" }],
    });
    const r = await runCallSearch(db, { trackerId: "t1" });
    expect(r.ok && r.rows.map((x) => x.sessionId)).toEqual(["kept"]);
  });

  it("a failed version read fails the filter, never an empty list", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const db = fakeDb({ tracker_hits: [{ tracker_id: "t1", session_id: "kept", transcript_version: 1 }] }, ["coaching_transcript_segments_current"]);
    expect(await runCallSearch(db, { trackerId: "t1" })).toEqual({ ok: false, status: 500, error: "The tracker filter failed." });
  });
});
