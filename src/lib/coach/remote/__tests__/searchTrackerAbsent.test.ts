import { describe, it, expect, vi } from "vitest";
import { parseCallSearch, runCallSearch } from "../search";

/**
 * C-CI-40 (Gong "does not contain"): calls that don't mention a tracker. No hit means "didn't say it" only on a call
 * the tracker was checked on: started since it was added, inside its call types, with a transcript, and no hit on the
 * CURRENT transcript. A tracker that is off, a draft or stage-limited is refused, since its unchecked calls can't be told apart.
 */
function fakeDb(tables: Record<string, Array<Record<string, unknown>>>, failing: string[] = []) {
  return {
    from: (t: string) => {
      const eqs: Array<[string, unknown]> = [];
      const ins: Array<[string, unknown[]]> = [];
      const gtes: Array<[string, string]> = [];
      const b: Record<string, unknown> = {};
      for (const m of ["select", "order", "limit", "not", "lte", "range"]) b[m] = () => b;
      b.eq = (k: string, v: unknown) => (eqs.push([k, v]), b);
      b.in = (k: string, v: unknown[]) => (ins.push([k, v]), b);
      b.gte = (k: string, v: string) => (gtes.push([k, v]), b);
      const rows = () =>
        (tables[t] ?? []).filter(
          (r) =>
            eqs.every(([k, v]) => r[k] === undefined || r[k] === v) &&
            ins.every(([k, v]) => r[k] === undefined || v.includes(r[k])) &&
            gtes.every(([k, v]) => r[k] === undefined || String(r[k]) >= v),
        );
      b.maybeSingle = async () => (failing.includes(t) ? { data: null, error: { message: "boom" } } : { data: rows()[0] ?? null, error: null });
      b.then = (res: (v: unknown) => unknown) => res(failing.includes(t) ? { data: null, error: { message: "boom" } } : { data: rows(), error: null });
      return b;
    },
  } as never;
}

const TRACKER = { id: "t1", company_id: "c1", active: true, draft: false, created_at: "2026-12-01T00:00:00Z", starts_on: null, ends_on: null, channels: null, stages: null };
const call = (id: string, startedAt: string, context = "phone") => ({ id, agent_id: "r1", context, client_label: null, started_at: startedAt, outcome: null });
const SESSIONS = [
  call("quiet", "2026-12-10T10:00:00Z"), // transcript, no hit → listed
  call("said", "2026-12-09T10:00:00Z"), // hit on its current transcript → not listed
  call("trimmed", "2026-12-08T10:00:00Z"), // hit only on an older version → listed
  call("silent", "2026-12-07T10:00:00Z"), // no transcript → not listed
  call("before", "2026-11-20T10:00:00Z"), // before the tracker was added → not listed
  call("video", "2026-12-06T10:00:00Z", "video"),
];
const base = (tracker: Record<string, unknown> = TRACKER) => ({
  keyword_trackers: [tracker],
  tracker_hits: [
    { tracker_id: "t1", session_id: "said", transcript_version: 1 },
    { tracker_id: "t1", session_id: "trimmed", transcript_version: 1 },
    { tracker_id: "t2", session_id: "quiet", transcript_version: 1 },
  ],
  coaching_transcript_segments_current: [
    { session_id: "quiet", version: 1 },
    { session_id: "said", version: 1 },
    { session_id: "trimmed", version: 2 },
    { session_id: "before", version: 1 },
    { session_id: "video", version: 1 },
  ],
  coaching_sessions: SESSIONS,
  profiles: [{ id: "r1", full_name: "Rae" }],
});
const ids = (r: Awaited<ReturnType<typeof runCallSearch>>) => (r.ok ? r.rows.map((x) => x.sessionId) : r);

describe("call search: calls that don't mention a tracker", () => {
  it("lists checked calls with no hit on their current transcript, and nothing else", async () => {
    expect(ids(await runCallSearch(fakeDb(base()), { trackerId: "t1", trackerAbsent: true }))).toEqual(["quiet", "trimmed", "video"]);
  });

  it("a tracker saved as a draft counts from when it went live, not when it was saved (0562)", async () => {
    expect(ids(await runCallSearch(fakeDb(base({ ...TRACKER, live_at: "2026-12-08T12:00:00Z" })), { trackerId: "t1", trackerAbsent: true }))).toEqual(["quiet"]);
  });

  it("a tracker limited to call types leaves other calls out (they were never checked)", async () => {
    expect(ids(await runCallSearch(fakeDb(base({ ...TRACKER, channels: ["phone"] })), { trackerId: "t1", trackerAbsent: true }))).toEqual(["quiet", "trimmed"]);
  });

  it("refuses a tracker that is off, a draft, or limited to deal stages", async () => {
    for (const [t, msg] of [
      [{ ...TRACKER, active: false }, /off/],
      [{ ...TRACKER, draft: true }, /draft/],
      [{ ...TRACKER, stages: ["demo"] }, /deal stages/],
    ] as const) {
      const r = await runCallSearch(fakeDb(base(t)), { trackerId: "t1", trackerAbsent: true });
      expect(r.ok).toBe(false);
      expect(!r.ok && r.status).toBe(400);
      expect(!r.ok && r.error).toMatch(msg);
    }
  });

  it("a smart tracker leaves out a call whose newest AI read failed or didn't run (0561); a later read that worked counts it again", async () => {
    const smart = { ...base({ ...TRACKER, kind: "smart" }), smart_tracker_scans: [
      { id: 1, session_id: "quiet", ok: false },
      { id: 2, session_id: "trimmed", ok: false },
      { id: 3, session_id: "trimmed", ok: true },
    ] };
    expect(ids(await runCallSearch(fakeDb(smart), { trackerId: "t1", trackerAbsent: true }))).toEqual(["trimmed", "video"]);
    // A keyword tracker never reads the AI's outcome.
    expect(ids(await runCallSearch(fakeDb({ ...smart, keyword_trackers: [TRACKER] }), { trackerId: "t1", trackerAbsent: true }))).toEqual(["quiet", "trimmed", "video"]);
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await runCallSearch(fakeDb(smart, ["smart_tracker_scans"]), { trackerId: "t1", trackerAbsent: true })).ok).toBe(false);
  });

  it("a failed hit read fails the filter, never lists every call as not mentioning it", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await runCallSearch(fakeDb(base(), ["tracker_hits"]), { trackerId: "t1", trackerAbsent: true })).toEqual({ ok: false, status: 500, error: "The tracker filter failed." });
  });

  it("parses trackerMode=without only with a tracker", () => {
    const t = "11111111-1111-1111-1111-111111111111";
    expect(parseCallSearch(new URLSearchParams(`tracker=${t}&trackerMode=without`))).toEqual({ filters: { trackerId: t, trackerAbsent: true } });
    expect(parseCallSearch(new URLSearchParams(`tracker=${t}&trackerMode=mentions`))).toEqual({ filters: { trackerId: t } });
    expect("error" in parseCallSearch(new URLSearchParams("trackerMode=without"))).toBe(true);
    expect("error" in parseCallSearch(new URLSearchParams(`tracker=${t}&trackerMode=maybe`))).toBe(true);
  });
});
