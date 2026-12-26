import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * POST/GET /api/coach/sales-session/pitch-score.
 *
 * The four assertions that matter here are not about status codes. They are about what gets
 * WRITTEN, because each of the four has the same failure mode: the write succeeds, nothing errors,
 * and a real number lands against the wrong person, the wrong week, or the wrong kind of
 * conversation.
 *
 *   1. rep_id is the SESSION'S rep, never the caller — or every manager-triggered score lands on
 *      the manager's leaderboard and the rep's stays empty.
 *   2. recorded_at is the RECORDING's time, never now() — the "recorded on the 4th, filed as the
 *      11th" bug this product has already shipped.
 *   3. A huddle is not scored against a door-to-door pitch rubric.
 *   4. An outcome the column cannot hold ('no_contact') is mapped, not forwarded — forwarding it
 *      fails the CHECK and loses the whole write AFTER the LLM has been paid for.
 */

// The run claim (review round 49): a stand-in for withAiRunClaim that holds a key while its run goes.
const claim = vi.hoisted(() => ({ keys: [] as string[], live: new Set<string>(), max: [] as number[], holder: [] as Array<number | undefined> }));
vi.mock("@/lib/api/aiRunClaim", async () => {
  const { NextResponse } = await import("next/server");
  return {
    withAiRunClaim: async (a: { key: string; maxDurationSeconds: number; holderMaxSeconds?: number }, run: (c: string) => Promise<unknown>) => {
      claim.keys.push(a.key);
      claim.max.push(a.maxDurationSeconds);
      claim.holder.push(a.holderMaxSeconds);
      if (claim.live.has(a.key)) return NextResponse.json({ error: "This is still being worked on. Check again in a minute.", building: true }, { status: 409 });
      claim.live.add(a.key);
      try {
        return await run("won");
      } finally {
        claim.live.delete(a.key);
      }
    },
  };
});
// Score visibility (0401): stubbed per test; by default every score is visible to the caller.
const scoreVis = vi.hoisted(() => ({ hidden: new Set<string>() }));
vi.mock("@/lib/coach/pitchScore/scoreVisibility", async (orig) => ({
  ...(await orig<typeof import("@/lib/coach/pitchScore/scoreVisibility")>()),
  visiblePitchIds: vi.fn(async (_a: unknown, _v: string, ids: string[]) => new Set(ids.filter((i) => !scoreVis.hidden.has(String(i))))),
}));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/api/callerScopedDb", () => ({ callerScopedDb: vi.fn(() => null) }));
vi.mock("@/lib/api/callerCompanyId", () => ({ callerCompanyId: vi.fn(async () => "co1") }));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: vi.fn(() => null) }));
vi.mock("@/lib/data/salesCoach", () => ({
  getSession: vi.fn(),
  getSessionTranscript: vi.fn(async () => [{ speaker: "agent", text: "Hey" }]),
}));
vi.mock("@/lib/coach/pitchScore/generatePitchScore", () => ({ generatePitchScore: vi.fn() }));
vi.mock("@/lib/coach/pitchScore/storePitchScore", () => ({ storePitchScore: vi.fn() }));
vi.mock("@/lib/api/requireSalesCoachManager", async () => (await import("@/test/salesCoachManagerMock")).salesCoachManagerMock(vi.fn()));
// The route builds the service-role client for the (mocked) archive; no key exists in tests.
// The existing-score check reads with the service role, pinned to the company (0401); `existingPitch` answers it.
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: vi.fn(() => {
    const q: Record<string, unknown> = {};
    q.select = () => q;
    q.eq = () => q;
    q.maybeSingle = () => existingPitch();
    q.order = () => q;
    q.limit = async () => ({ data: [{ scorecard: "door", visibility: "managers" }], error: null });
    return { from: () => q };
  }),
}));
vi.mock("@/lib/audit/recordAudit", () => ({ recordAudit: vi.fn(async () => true) }));
vi.mock("@/lib/coach/pitchScore/scoreHistory", () => ({
  archivePitchScore: vi.fn(),
  recordProvenance: vi.fn(async () => true),
}));
vi.mock("@/lib/coach/pitchScore/readPitchScore", () => ({
  readPitchScore: vi.fn(),
  PitchScoreReadError: class PitchScoreReadError extends Error {},
}));

import { createClient } from "@/lib/supabase/server";
import { getSession } from "@/lib/data/salesCoach";
import { generatePitchScore } from "@/lib/coach/pitchScore/generatePitchScore";
import { storePitchScore } from "@/lib/coach/pitchScore/storePitchScore";
import { readPitchScore, PitchScoreReadError } from "@/lib/coach/pitchScore/readPitchScore";
import { rateLimit } from "@/lib/api/rateLimit";
import { requireSalesCoachManager } from "@/lib/api/requireSalesCoachManager";
import { archivePitchScore } from "@/lib/coach/pitchScore/scoreHistory";
import { recordAudit } from "@/lib/audit/recordAudit";
import { POST, GET } from "../route";

const asMock = (fn: unknown) => fn as ReturnType<typeof vi.fn>;
const SID = "11111111-1111-4111-8111-111111111111";

const RECORDED_AT = "2026-09-04T18:00:00.000Z";

const SESSION = {
  id: SID,
  companyId: "co1",
  agentId: "rep-who-gave-the-pitch",
  sessionKind: "sales",
  clientLabel: "Maple Ct",
  startedAt: RECORDED_AT,
  endedAt: "2026-09-04T18:07:30.000Z",
  audioDurationSeconds: 412,
  audioAssetUrl: "https://example.test/a.mp3",
  outcome: "sold",
};

const SCORE = {
  ok: true as const,
  score: { total: 80.3, base: 62.4, bonus: 20, violations: 2, rubricVersion: "attfiber-v1" },
  elements: [],
  bonuses: [],
  violations: [],
  timestampsUnavailable: false,
};

/** The caller's existing-score lookup: `{ data: { id } }` when the session is already scored. */
const existingPitch = vi.fn(async () => ({ data: null as { id: string } | null, error: null as { message: string } | null }));

const setAuth = (userId: string | null) =>
  asMock(createClient).mockResolvedValue({
    auth: { getUser: async () => ({ data: { user: userId ? { id: userId } : null } }) },
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: () => existingPitch() }) }) }),
  });

const postReq = (body: unknown = { sessionId: SID }) =>
  ({ json: async () => body, headers: new Headers() }) as unknown as Parameters<typeof POST>[0];

const getReq = (sessionId: string | null) =>
  ({ nextUrl: { searchParams: { get: () => sessionId } } }) as unknown as Parameters<typeof GET>[0];

beforeEach(() => {
  vi.clearAllMocks();
  asMock(rateLimit).mockReturnValue(null);
  setAuth("a-manager");
  existingPitch.mockResolvedValue({ data: null, error: null });
  asMock(requireSalesCoachManager).mockResolvedValue({ userId: "a-manager", companyId: "co1" });
  asMock(archivePitchScore).mockResolvedValue({ ok: true, earlierOverrides: 0 });
  asMock(getSession).mockResolvedValue({ ...SESSION });
  asMock(generatePitchScore).mockResolvedValue(SCORE);
  asMock(storePitchScore).mockResolvedValue({ ok: true, pitchId: "pitch-1" });
  vi.spyOn(console, "error").mockImplementation(() => {});
  claim.keys = [];
  claim.max = [];
  claim.holder = [];
  claim.live.clear();
});

const storedArgs = () => asMock(storePitchScore).mock.calls[0]![0] as Record<string, unknown>;

describe("what gets written", () => {
  it("files the score against the SESSION'S rep, not the manager who triggered it", async () => {
    setAuth("a-manager");
    const res = await POST(postReq());
    expect(res.status).toBe(200);
    expect(storedArgs().repId).toBe("rep-who-gave-the-pitch");
    expect(storedArgs().repId).not.toBe("a-manager");
  });

  it("uses the recording's own time, not now()", async () => {
    await POST(postReq());
    expect(storedArgs().recordedAt).toBe(RECORDED_AT);
    // An upload processed days later would otherwise land in the wrong week on the leaderboard.
    expect(new Date(storedArgs().recordedAt as string).getUTCDate()).toBe(4);
  });

  it("prefers the real audio length over the started..ended wall-clock", async () => {
    // For an upload, wall-clock is when the FILE was processed — 450s here vs 412s of real audio.
    await POST(postReq());
    expect(storedArgs().durationS).toBe(412);
  });

  it("falls back to wall-clock when there is no measured audio length", async () => {
    asMock(getSession).mockResolvedValue({ ...SESSION, audioDurationSeconds: null });
    await POST(postReq());
    expect(storedArgs().durationS).toBe(450);
  });

  it("stores no duration for an auto-closed session, never its hours of idle wall-clock", async () => {
    // 2026-10-01, from production: auto-close-stale-cron ends an abandoned session 6+ hours after it started
    // (the 0070 trigger stamps ended_at = now()). 10 unscored sessions would have been stored as 6-hour pitches.
    // The shared rule (conversationDurationSeconds) caps a wall-clock span at 4 h and calls it unknown.
    asMock(getSession).mockResolvedValue({
      ...SESSION,
      audioDurationSeconds: null,
      endedAt: "2026-09-04T23:20:00.000Z",
    });
    await POST(postReq());
    expect(storedArgs().durationS).toBeNull();
  });

  it("stores no duration at all for a session that never ended", async () => {
    asMock(getSession).mockResolvedValue({
      ...SESSION,
      audioDurationSeconds: null,
      endedAt: null,
    });
    await POST(postReq());
    expect(storedArgs().durationS).toBeNull();
  });
});

// 0402 (review): a first score on a scorecard hidden from the caller is stored, but its numbers don't come back.
describe("a first score the caller may not see", () => {
  it("is stored; the response says hidden and carries no score", async () => {
    const { visiblePitchIds } = await import("@/lib/coach/pitchScore/scoreVisibility");
    (visiblePitchIds as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce(new Set());
    const res = await POST(postReq());
    const body = await res.json();
    expect(storePitchScore).toHaveBeenCalled();
    expect(body.hidden).toBe(true);
    expect(body.score).toBeUndefined();
  });
});

describe("the outcome vocabularies differ", () => {
  it.each(["sold", "follow_up", "no_sale"])("passes %s through", async (outcome) => {
    asMock(getSession).mockResolvedValue({ ...SESSION, outcome });
    await POST(postReq());
    expect(storedArgs().outcome).toBe(outcome);
  });

  it.each(["no_contact", "undecided", null])("maps %s to null", async (outcome) => {
    // pitches.outcome allows three values. Forwarding a fourth violates the CHECK and loses the
    // whole write AFTER the LLM call was paid for. And a door nobody answered is not a "no_sale" —
    // recording it as one would make the sold-rate, a hard metric, a lie.
    asMock(getSession).mockResolvedValue({ ...SESSION, outcome });
    await POST(postReq());
    expect(storedArgs().outcome).toBeNull();
  });
});

describe("what is not scored", () => {
  it.each(["huddle", "meeting"])("refuses a %s with a reason, and never calls the LLM", async (kind) => {
    asMock(getSession).mockResolvedValue({ ...SESSION, sessionKind: kind });
    const res = await POST(postReq());
    expect(res.status).toBe(409);
    expect((await res.json()).error).toContain(kind);
    // Refused BEFORE the spend — scoring then discarding is the empty-but-billed shape.
    expect(generatePitchScore).not.toHaveBeenCalled();
    expect(storePitchScore).not.toHaveBeenCalled();
  });

  it("scores a sales session", async () => {
    expect((await POST(postReq())).status).toBe(200);
    expect(generatePitchScore).toHaveBeenCalled();
  });
});

describe("no failure is ever stored as a score", () => {
  it.each([
    ["no_agent_turns", 422],
    ["suppressed", 502],
    ["llm_empty", 502],
    ["parse_failed", 502],
  ])("%s → %i, and nothing is written", async (failure, status) => {
    asMock(generatePitchScore).mockResolvedValue({ ok: false, failure });
    const res = await POST(postReq());
    expect(res.status).toBe(status);
    expect(storePitchScore).not.toHaveBeenCalled();
    // A reason the caller can act on, not a bare failure code.
    expect((await res.json()).error).toBeTruthy();
  });

  it("500s when the write fails, and does not report a pitch id", async () => {
    asMock(storePitchScore).mockResolvedValue({ ok: false, cause: "database" });
    const res = await POST(postReq());
    expect(res.status).toBe(500);
    expect((await res.json()).pitchId).toBeUndefined();
  });

  it("does not leak the database's message on a write failure", async () => {
    asMock(storePitchScore).mockResolvedValue({ ok: false, cause: "database" });
    const body = await (await POST(postReq())).json();
    expect(JSON.stringify(body)).not.toMatch(/constraint|column|relation/i);
  });
});

describe("access", () => {
  it("401 unauthenticated", async () => {
    setAuth(null);
    expect((await POST(postReq())).status).toBe(401);
  });

  it("404 for a peer rep — getSession is null (the IDOR gate)", async () => {
    asMock(getSession).mockResolvedValue(null);
    const res = await POST(postReq());
    expect(res.status).toBe(404);
    expect(generatePitchScore).not.toHaveBeenCalled();
  });

  it("honours the rate limiter before doing anything", async () => {
    asMock(rateLimit).mockReturnValue(new Response(null, { status: 429 }));
    expect((await POST(postReq())).status).toBe(429);
    expect(getSession).not.toHaveBeenCalled();
  });

  it("rejects a body without a uuid sessionId", async () => {
    const res = await POST(postReq({ sessionId: "not-a-uuid" }));
    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(generatePitchScore).not.toHaveBeenCalled();
  });
});

describe("re-score (RSS Phase 0 step 5, Gong F15.15, D3)", () => {
  const REP = "rep-who-gave-the-pitch";
  const scored = () => existingPitch.mockResolvedValue({ data: { id: "pitch-1" }, error: null });

  it("a rep re-scoring their own scored pitch is refused with a dispute hint, before any archive or spend", async () => {
    setAuth(REP);
    asMock(requireSalesCoachManager).mockResolvedValue(null);
    scored();
    const res = await POST(postReq({ sessionId: SID, reason: "try again" }));
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ failure: "rescore_refused", hint: "dispute" });
    expect(archivePitchScore).not.toHaveBeenCalled();
    expect(generatePitchScore).not.toHaveBeenCalled();
  });

  it("a rep's FIRST score still runs", async () => {
    setAuth(REP);
    asMock(requireSalesCoachManager).mockResolvedValue(null);
    const res = await POST(postReq());
    expect(res.status).toBe(200);
    expect(archivePitchScore).not.toHaveBeenCalled();
    expect((await res.json()).rescored).toBe(false);
  });

  it("a manager re-score without a reason is refused, before any archive or spend", async () => {
    scored();
    const res = await POST(postReq());
    expect(res.status).toBe(403);
    expect((await res.json()).error).toMatch(/reason/);
    expect(archivePitchScore).not.toHaveBeenCalled();
    expect(generatePitchScore).not.toHaveBeenCalled();
  });

  it("a manager who is the pitch's own rep cannot re-score it", async () => {
    setAuth(REP);
    asMock(requireSalesCoachManager).mockResolvedValue({ userId: REP, companyId: "co1" });
    scored();
    expect((await POST(postReq({ sessionId: SID, reason: "my own" }))).status).toBe(403);
    expect(generatePitchScore).not.toHaveBeenCalled();
  });

  it("a manager re-score archives FIRST, then scores, and hands back the earlier-override count", async () => {
    scored();
    asMock(archivePitchScore).mockResolvedValue({ ok: true, earlierOverrides: 2 });
    const res = await POST(postReq({ sessionId: SID, reason: "audio was re-uploaded" }));
    expect(res.status).toBe(200);
    expect(archivePitchScore).toHaveBeenCalledWith(expect.anything(), {
      pitchId: "pitch-1",
      companyId: "co1",
      archivedBy: "a-manager",
      reason: "audio was re-uploaded",
    });
    expect(asMock(archivePitchScore).mock.invocationCallOrder[0]!).toBeLessThan(
      asMock(generatePitchScore).mock.invocationCallOrder[0]!
    );
    expect(await res.json()).toMatchObject({ rescored: true, earlierOverrides: 2 });
    // Phase 8 (0284): the re-score is in the audit log, with who, what and why.
    expect(recordAudit).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      companyId: "co1", actorId: "a-manager", action: "score.rescore", objectId: SID,
      meta: expect.objectContaining({ reason: "audio was re-uploaded", earlierOverrides: 2 }),
    }));
  });

  it.each([
    ["not_applied", 503],
    ["database", 500],
  ])("an archive that fails (%s → %i) means nothing is re-scored", async (cause, status) => {
    scored();
    asMock(archivePitchScore).mockResolvedValue({ ok: false, cause });
    const res = await POST(postReq({ sessionId: SID, reason: "audio fixed" }));
    expect(res.status).toBe(status);
    expect(generatePitchScore).not.toHaveBeenCalled();
    expect(recordAudit).not.toHaveBeenCalled(); // nothing happened, so nothing is recorded
    expect(storePitchScore).not.toHaveBeenCalled();
  });

  it("a score hidden from the caller by its scorecard can't be re-scored by them (0401)", async () => {
    scored();
    scoreVis.hidden = new Set(["pitch-1"]);
    const res = await POST(postReq({ sessionId: SID, reason: "audio fixed" }));
    scoreVis.hidden = new Set();
    expect(res.status).toBe(403);
    expect(generatePitchScore).not.toHaveBeenCalled();
    expect(archivePitchScore).not.toHaveBeenCalled();
  });

  it("a failed existing-score read is a 500, never treated as unscored", async () => {
    existingPitch.mockResolvedValue({ data: null, error: { message: "boom" } });
    expect((await POST(postReq())).status).toBe(500);
    expect(generatePitchScore).not.toHaveBeenCalled();
  });
});

describe("GET readback", () => {
  it("400 without a sessionId", async () => {
    expect((await GET(getReq(null))).status).toBe(400);
  });

  it("401 unauthenticated", async () => {
    setAuth(null);
    expect((await GET(getReq(SID))).status).toBe(401);
  });

  it("404 for a peer rep, before the pitch is read", async () => {
    asMock(getSession).mockResolvedValue(null);
    expect((await GET(getReq(SID))).status).toBe(404);
    expect(readPitchScore).not.toHaveBeenCalled();
  });

  it("a call started without the rubric (0565) says so, so no screen waits for a score", async () => {
    asMock(getSession).mockResolvedValue({ ...SESSION, rubricScored: false });
    const body = await (await GET(getReq(SID))).json();
    expect(body).toEqual({ pitch: null, rubricOff: true });
    expect(readPitchScore).not.toHaveBeenCalled();
  });

  it("returns null rather than 404 for a session that exists but was never scored", async () => {
    // Distinct states. 404 means "you may not see this"; null means "nothing has scored it yet",
    // and the UI offers a Score button for the second and nothing for the first.
    asMock(readPitchScore).mockResolvedValue(null);
    const res = await GET(getReq(SID));
    expect(res.status).toBe(200);
    expect((await res.json()).pitch).toBeNull();
  });

  it("a score hidden from the caller by its scorecard (0401) says scored-and-hidden, never 'not scored'", async () => {
    asMock(readPitchScore).mockResolvedValue(null);
    existingPitch.mockResolvedValue({ data: { id: "p9" }, error: null });
    const body = await (await GET(getReq(SID))).json();
    expect(body).toEqual({ pitch: null, hidden: { visibility: "managers" } });
  });

  it("a FAILED read is a 500, never { pitch: null } — null shows 'Not scored yet' and a paid re-score (2026-10-08)", async () => {
    asMock(readPitchScore).mockRejectedValue(new PitchScoreReadError("read failed"));
    const res = await GET(getReq(SID));
    expect(res.status).toBe(500);
    expect((await res.json()).pitch).toBeUndefined();
  });

  it("returns the stored pitch for the owner or a manager", async () => {
    asMock(readPitchScore).mockResolvedValue({ id: "p1", total: 80.3 });
    const body = await (await GET(getReq(SID))).json();
    expect(body.pitch).toMatchObject({ id: "p1", total: 80.3 });
  });

  it("reads through the CALLER's client, not an anonymous one", async () => {
    // Scoped for identity, anonymous for the read is the shape that has cost five defects here:
    // a phone caller would get an honest-looking "not scored yet" for a pitch that exists.
    asMock(readPitchScore).mockResolvedValue(null);
    await GET(getReq(SID));
    expect(asMock(readPitchScore).mock.calls[0]![1]).toBeTruthy();
  });
});

describe("one grading of a call at a time (review round 49)", () => {
  it("a grading of this call already going is a 409 building: nothing archived, nothing paid; the first press runs", async () => {
    claim.live.add(`pitch_score:${SID}`);
    const held = await POST(postReq());
    expect(held.status).toBe(409);
    expect(await held.json()).toMatchObject({ building: true });
    expect(generatePitchScore).not.toHaveBeenCalled();
    expect(storePitchScore).not.toHaveBeenCalled();
    claim.live.clear();
    const first = await POST(postReq());
    expect(first.status).toBe(200);
    expect(generatePitchScore).toHaveBeenCalledTimes(1);
    expect(claim.keys).toEqual([`pitch_score:${SID}`, `pitch_score:${SID}`]);
    expect(claim.max).toEqual([60, 60]);
    // The server's own gradings hold the same key for up to 300 s (review round 50): a stale claim is cleared by that.
    expect(claim.holder).toEqual([300, 300]);
  });

  it("a manager's re-score while a grading is going archives nothing and pays nothing", async () => {
    existingPitch.mockResolvedValue({ data: { id: "pitch-1" }, error: null });
    claim.live.add(`pitch_score:${SID}`);
    const held = await POST(postReq({ sessionId: SID, reason: "audio was re-uploaded" }));
    expect(held.status).toBe(409);
    expect(archivePitchScore).not.toHaveBeenCalled();
    expect(generatePitchScore).not.toHaveBeenCalled();
  });
});
