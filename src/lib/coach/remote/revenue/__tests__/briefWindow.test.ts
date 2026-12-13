import { describe, it, expect, vi } from "vitest";
import { BRIEF_WINDOWS, inWindow, parseBriefWindow, sinceFromRequest, windowSince } from "../briefWindow";

/** A brief's time frame (C-AI-05): all, or the last 30 / 90 / 180 days of calls. */
const NOW = new Date("2026-12-13T12:00:00Z");

describe("briefWindow", () => {
  it("the frames on offer", () => {
    expect(BRIEF_WINDOWS).toEqual(["all", "30", "90", "180"]);
  });
  it("parses ?window=: missing is all; a value off the list is refused", () => {
    expect(parseBriefWindow(null)).toBe("all");
    expect(parseBriefWindow("")).toBe("all");
    expect(parseBriefWindow("90")).toBe("90");
    expect(parseBriefWindow("7")).toBeNull();
    expect(parseBriefWindow("all; drop")).toBeNull();
  });
  it("the earliest call start a frame keeps", () => {
    expect(windowSince("all", NOW)).toBeUndefined();
    expect(windowSince("30", NOW)).toBe("2026-11-13T12:00:00.000Z");
    expect(windowSince("180", NOW)).toBe("2026-06-16T12:00:00.000Z");
  });
  it("in the frame: at or after its start; no frame keeps everything", () => {
    expect(inWindow("2026-11-13T12:00:00Z", "2026-11-13T12:00:00.000Z")).toBe(true);
    expect(inWindow("2026-11-13T11:59:59Z", "2026-11-13T12:00:00.000Z")).toBe(false);
    expect(inWindow("2020-01-01T00:00:00Z", undefined)).toBe(true);
  });
  it("from a request: the frame's start, or null for a bad value", () => {
    expect(sinceFromRequest(new URL("http://x/a?window=30"), NOW)).toEqual({ since: "2026-11-13T12:00:00.000Z" });
    expect(sinceFromRequest(new URL("http://x/a"), NOW)).toEqual({ since: undefined });
    expect(sinceFromRequest(new URL("http://x/a?window=x"), NOW)).toBeNull();
  });
});

vi.mock("server-only", () => ({}));
vi.mock("../../followThrough", () => ({ loadLines: vi.fn(async (_db: unknown, id: string) => ({ version: 1, lines: [{ seq: 1, speaker: "customer", text: id, atMs: null }] })) }));
import { loadDealCalls } from "../dealCalls";

const db = {
  from: (table: string) => {
    const q: Record<string, unknown> = {};
    for (const m of ["select", "eq", "order", "limit", "in"]) q[m] = () => q;
    q.then = (r: (v: unknown) => unknown) =>
      r({
        data: table === "remote_prospect_calls"
          ? [{ session_id: "new" }, { session_id: "mid" }, { session_id: "old" }]
          : [
              { id: "new", started_at: "2026-12-10T10:00:00Z", audio_started_at: null, context: "video", session_kind: "sales" },
              { id: "mid", started_at: "2026-10-01T10:00:00Z", audio_started_at: null, context: "phone", session_kind: "sales" },
              { id: "old", started_at: "2026-03-01T10:00:00Z", audio_started_at: null, context: "video", session_kind: "sales" },
            ],
        error: null,
      });
    return q;
  },
} as never;

describe("loadDealCalls with a time frame", () => {
  it("keeps only the calls inside the frame; none keeps the newest as before; linked still counts every call", async () => {
    const framed = await loadDealCalls(db, "d1", { since: windowSince("30", NOW) });
    expect(framed !== "failed" && framed.calls.map((c) => c.sessionId)).toEqual(["new"]);
    expect(framed !== "failed" && framed.linked).toBe(3);
    const ninety = await loadDealCalls(db, "d1", { since: windowSince("90", NOW) });
    expect(ninety !== "failed" && ninety.calls.map((c) => c.sessionId)).toEqual(["new", "mid"]);
    const all = await loadDealCalls(db, "d1");
    expect(all !== "failed" && all.calls.map((c) => c.sessionId)).toEqual(["new", "mid", "old"]);
  });
});
