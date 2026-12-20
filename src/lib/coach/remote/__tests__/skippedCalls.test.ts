import { describe, it, expect } from "vitest";
import { skippedCalls } from "../skippedCalls";

/**
 * Skipped and failed calls (Phase 15a; Gong F5.9): the latest reason per call; a call scored after failing, a live
 * call, or a call the reader can't see is left out; counts per reason, most first; on-purpose skips marked as such.
 */
const f = (id: number, session: string, code: string, at: string) => ({ id, session_id: session, reason_code: code, created_at: at });
const s = (id: string, status = "ended", started = "2026-11-20T10:00:00Z") => ({ id, agent_id: "r1", started_at: started, client_label: null, status });

describe("calls not processed", () => {
  it("the latest reason per call; a scored, live or unseen call is left out", () => {
    const r = skippedCalls(
      [
        f(1, "a", "TRANSCRIBE_TIMEOUT", "2026-11-20T10:00:00Z"),
        f(2, "a", "NO_SPEECH", "2026-11-21T10:00:00Z"),
        f(3, "b", "NO_AUDIO", "2026-11-20T10:00:00Z"), // scored later
        f(4, "c", "NO_AUDIO", "2026-11-20T10:00:00Z"), // still live
        f(5, "d", "NO_AUDIO", "2026-11-20T10:00:00Z"), // not visible to the reader
        f(6, "e", "NOT_A_SALES_CALL", "2026-11-20T10:00:00Z"),
        f(7, "g", "SOMETHING_NEW", "2026-11-20T10:00:00Z"), // not a known reason
      ],
      [s("a", "ended", "2026-11-21T09:00:00Z"), s("b"), s("c", "active"), s("e"), s("g")],
      new Set(["b"]),
    );
    expect(r.calls.map((c) => [c.sessionId, c.reason, c.kind])).toEqual([
      ["a", "No speech heard", "failed"],
      ["e", "Not a sales call", "not_scored"],
    ]);
    expect(r.byReason).toEqual([
      { code: "NOT_A_SALES_CALL", reason: "Not a sales call", kind: "not_scored", count: 1 },
      { code: "NO_SPEECH", reason: "No speech heard", kind: "failed", count: 1 },
    ]);
  });
  it("a no-rubric call leaves the list once its coaching is stored; one still uncoached stays (review 2026-12-21)", () => {
    const nr = (id: string) => ({ ...s(id), rubric_scored: false });
    const r = skippedCalls(
      [f(1, "a", "TRANSCRIBE_TIMEOUT", "2026-11-20T10:00:00Z"), f(2, "b", "AI_UNAVAILABLE", "2026-11-20T10:00:00Z"), f(3, "c", "AI_UNAVAILABLE", "2026-11-20T10:00:00Z")],
      [nr("a"), nr("b"), s("c")],
      new Set(),
      new Map([["a", "2026-11-20T11:00:00Z"], ["c", "2026-11-20T11:00:00Z"]]),
    );
    expect(r.calls.map((c) => c.sessionId).sort()).toEqual(["b", "c"]);
  });
  it("coaching stored before a later failure doesn't hide that failure (supervisor 2026-12-21)", () => {
    const nr = (id: string) => ({ ...s(id), rubric_scored: false });
    const r = skippedCalls(
      [f(1, "a", "AI_UNAVAILABLE", "2026-11-20T12:00:00Z"), f(2, "b", "AI_UNAVAILABLE", "2026-11-20T10:00:00Z")],
      [nr("a"), nr("b")],
      new Set(),
      new Map([["a", "2026-11-20T11:00:00Z"], ["b", "2026-11-20T11:00:00Z"]]),
    );
    expect(r.calls.map((c) => c.sessionId)).toEqual(["a"]);
  });
  it("nothing failed, nothing listed", () => {
    expect(skippedCalls([], [s("a")], new Set())).toEqual({ calls: [], byReason: [] });
  });
});
