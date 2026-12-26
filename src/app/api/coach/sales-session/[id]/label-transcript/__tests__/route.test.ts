import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * POST /api/coach/sales-session/[id]/label-transcript — the diarized-transcript labeler that makes the B1
 * recording flow work (its output is the canonical transcript every coach engine + the After-Pitch Summary
 * read). Previously untested. The load-bearing behavior: the tapped agent speaker becomes 'agent' and EVERY
 * other speaker becomes 'customer' — a mislabel here silently swaps who's the rep vs the prospect and corrupts
 * all downstream coaching. Also pins the auth gate and 404 for an inaccessible session.
 */
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/supabase/auth-helpers", () => ({ getCurrentCompanyId: vi.fn(async () => "co1") }));
vi.mock("@/lib/coach/v5/generateSessionArtifacts", () => ({
  generateSessionArtifacts: vi.fn(async () => ({})),
}));
// The run claim a press of Score this pitch takes (review round 50): free unless a test holds the call's key.
const runClaim = vi.hoisted(() => ({ held: new Set<string>(), asked: [] as Array<{ key: string; staleMs: number }> }));
vi.mock("@/lib/api/aiRunClaim", async (orig) => ({
  ...(await orig<typeof import("@/lib/api/aiRunClaim")>()),
  claimServerRun: vi.fn(async (a: { key: string; staleMs: number }) => {
    runClaim.asked.push({ key: a.key, staleMs: a.staleMs });
    return runClaim.held.has(a.key) ? null : async () => {};
  }),
}));
vi.mock("@/lib/coach/pitchScore/scoreSession", () => ({
  scoreSession: vi.fn(async () => ({ ok: true, pitchId: "p1", alreadyScored: false })),
}));
// Run after()'s callback synchronously so the test can assert the post-response generation fired.
vi.mock("next/server", async (importOriginal) => {
  const actual = (await importOriginal()) as Record<string, unknown>;
  return { ...actual, after: (fn: () => unknown) => void fn() };
});
vi.mock("@/lib/data/salesCoach", () => ({
  getSession: vi.fn(),
  getSessionTranscript: vi.fn(async () => []),
  appendTranscriptSegment: vi.fn(async () => ({})),
  replaceSessionTranscript: vi.fn(async () => ({ ok: true, count: 3 })),
  hasCanonicalTranscript: (s: Array<{ speaker: string }>) => s.some((x) => x.speaker === "agent"),
  ALREADY_HAS_TRANSCRIPT: "This session already has a transcript — start a new session to log a different call.",
}));

import { createClient } from "@/lib/supabase/server";
import { getCurrentCompanyId } from "@/lib/supabase/auth-helpers";
import { generateSessionArtifacts } from "@/lib/coach/v5/generateSessionArtifacts";
import { scoreSession } from "@/lib/coach/pitchScore/scoreSession";
import {
  getSession,
  getSessionTranscript,
  appendTranscriptSegment,
  replaceSessionTranscript,
} from "@/lib/data/salesCoach";
import { POST } from "../route";

const setAuth = (userId: string | null) =>
  (createClient as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
    auth: { getUser: async () => ({ data: { user: userId ? { id: userId } : null } }) },
  });

const ctx = { params: Promise.resolve({ id: "sess1" }) };
const req = (body: unknown) => ({ json: async () => body }) as unknown as Parameters<typeof POST>[0];

beforeEach(() => {
  vi.clearAllMocks();
  (getSession as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({ id: "sess1", agentId: "rep1" });
  // Default: no transcript yet, so the append-only double-write guard lets the first label through.
  (getSessionTranscript as unknown as ReturnType<typeof vi.fn>).mockResolvedValue([]);
});

const BODY = {
  agentSpeakerId: "spk_A",
  segments: [
    { speakerId: "spk_A", text: "Hi, I'm from Acme.", seq: 0 },
    { speakerId: "spk_B", text: "Not interested.", seq: 1 },
    { speakerId: "spk_A", text: "Totally fair — one question?", seq: 2 },
  ],
};

describe("POST /label-transcript", () => {
  it("401 unauthenticated", async () => {
    setAuth(null);
    expect((await POST(req(BODY), ctx)).status).toBe(401);
    expect(appendTranscriptSegment).not.toHaveBeenCalled();
  });

  it("404 when the session isn't found/accessible (RLS)", async () => {
    setAuth("rep1");
    (getSession as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(null);
    expect((await POST(req(BODY), ctx)).status).toBe(404);
    expect(appendTranscriptSegment).not.toHaveBeenCalled();
  });

  it("403 when the caller is a same-company NON-owner (no cross-user transcript injection)", async () => {
    // getSession is company-scoped (owner OR same-company manager), so a colleague passes the 404 gate.
    // The owner check must then stop them appending fabricated segments into another rep's transcript.
    setAuth("colleague2");
    expect((await POST(req(BODY), ctx)).status).toBe(403);
    expect(appendTranscriptSegment).not.toHaveBeenCalled();
  });

  it("400 on an invalid body (no segments)", async () => {
    setAuth("rep1");
    expect((await POST(req({ agentSpeakerId: "spk_A", segments: [] }), ctx)).status).toBe(400);
  });

  it("409 when the session already has a transcript (append-only double-write guard, A30)", async () => {
    // A second upload — or an upload on top of a live transcript that already saved — must NOT
    // double-append onto the record the after-pitch review runs on. Live coaching writes via
    // /finalize + /segments, not this route, so this guard can't block a live save.
    setAuth("rep1");
    (getSessionTranscript as unknown as ReturnType<typeof vi.fn>).mockResolvedValue([
      { speaker: "agent", text: "existing", seq: 0 },
    ]);
    const res = await POST(req(BODY), ctx);
    expect(res.status).toBe(409);
    expect((await res.json()).alreadyHasTranscript).toBe(true);
    expect(appendTranscriptSegment).not.toHaveBeenCalled();
    expect(replaceSessionTranscript).not.toHaveBeenCalled(); // never clobber a canonical (has-agent) transcript
    // Nothing appended → no post-call generation (can't double-generate on a re-label).
    expect(generateSessionArtifacts).not.toHaveBeenCalled();
  });

  it("OVERWRITES a broken 0-agent-turns transcript ATOMICALLY (recovery re-transcribe), not 409", async () => {
    // The recovery case (2026-08-13): the existing transcript has segments but ZERO agent turns (one-sided /
    // all-`unknown` → no "Your read"). It's broken, not canonical, so the re-transcribe REPLACES it via the
    // ATOMIC replace RPC (delete+insert in one tx — audit 2026-08-14 finding ①), never a delete-then-append
    // pair. Contrast with the 409 test above (that one has an agent segment → canonical → never clobbered).
    setAuth("rep1");
    (getSessionTranscript as unknown as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce([
        { speaker: "customer", text: "old customer turn", seq: 0 },
        { speaker: "unknown", text: "old undecided turn", seq: 1 },
      ]) // pre-write: broken, 0 agent turns → overwrite
      .mockResolvedValueOnce([
        { speaker: "agent", text: "Hi, I'm from Acme.", seq: 0 },
        { speaker: "customer", text: "Not interested.", seq: 1 },
      ]); // post-write read for generation
    const res = await POST(req(BODY), ctx);
    expect(res.status).toBe(200);
    // Atomic replace with the 3 labeled segments; NOT a plain append onto surviving rows.
    expect(replaceSessionTranscript).toHaveBeenCalledTimes(1);
    const [sid, segs] = (replaceSessionTranscript as unknown as ReturnType<typeof vi.fn>).mock
      .calls[0] as [string, unknown[]];
    expect(sid).toBe("sess1");
    expect(segs).toHaveLength(3);
    expect(appendTranscriptSegment).not.toHaveBeenCalled(); // never line-by-line
    expect(await res.json()).toEqual({ appended: 3, requested: 3 });
  });

  it("500 and NO false success when the atomic replace of the broken transcript fails (original preserved)", async () => {
    // Audit 2026-08-14 finding ①: the overwrite is one atomic RPC. If it fails, the original transcript is
    // rolled back intact and the route 500s — never a partial/destroyed record, never a false 200.
    setAuth("rep1");
    (getSessionTranscript as unknown as ReturnType<typeof vi.fn>).mockResolvedValue([
      { speaker: "customer", text: "old customer turn", seq: 0 },
      { speaker: "unknown", text: "old undecided turn", seq: 1 },
    ]); // broken, 0 agent turns → tries to overwrite
    (replaceSessionTranscript as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce({ ok: false, count: 0 });
    const res = await POST(req(BODY), ctx);
    expect(res.status).toBe(500);
    expect(appendTranscriptSegment).not.toHaveBeenCalled();
    expect(generateSessionArtifacts).not.toHaveBeenCalled();
  });

  it("labels the tapped speaker 'agent' and every other speaker 'customer'", async () => {
    setAuth("rep1");
    const res = await POST(req(BODY), ctx);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ appended: 3, requested: 3 });
    const calls = ((replaceSessionTranscript as unknown as ReturnType<typeof vi.fn>).mock.calls[0]![1] as Array<{ speaker: string; seq: number }>).map(
      (c) => ({ speaker: c.speaker, seq: c.seq })
    );
    expect(calls).toEqual([
      { speaker: "agent", seq: 0 }, // spk_A = tapped agent
      { speaker: "customer", seq: 1 }, // spk_B = the other voice
      { speaker: "agent", seq: 2 },
    ]);
  });

  it("generates the post-call artifacts from the labeled transcript (uploaded-recording parity with /finalize)", async () => {
    // The regression this guards: an uploaded-recording session had a transcript but NO summary/dissect,
    // because /finalize (which generates them for LIVE sessions) is never called on the upload path. This
    // route must now trigger the SAME shared generation after appending — else the founder-reported "new
    // sessions have no summary page" (2026-08-12) returns.
    setAuth("rep1");
    // The full transcript is read back AFTER append and passed to generation.
    (getSessionTranscript as unknown as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce([]) // the pre-append 409 guard check
      .mockResolvedValueOnce([
        { speaker: "agent", text: "Hi, I'm from Acme.", seq: 0 },
        { speaker: "customer", text: "Not interested.", seq: 1 },
      ]);
    const res = await POST(req(BODY), ctx);
    expect(res.status).toBe(200);
    expect(getCurrentCompanyId).toHaveBeenCalled();
    expect(generateSessionArtifacts).toHaveBeenCalledTimes(1);
    const [arg] =
      (generateSessionArtifacts as unknown as ReturnType<typeof vi.fn>).mock.calls[0] ?? [];
    expect(arg).toMatchObject({ companyId: "co1", actorId: "rep1", sessionId: "sess1" });
    expect((arg as { segments: unknown[] }).segments).toHaveLength(2);
  });

  it("skips generation when there is no company context (never runs ungated)", async () => {
    setAuth("rep1");
    (getCurrentCompanyId as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce(null);
    const res = await POST(req(BODY), ctx);
    expect(res.status).toBe(200); // the transcript still saves
    expect(generateSessionArtifacts).not.toHaveBeenCalled();
  });

  it("still returns 200 (the transcript is saved) if the post-append read for generation throws", async () => {
    // The append already succeeded; scheduling generation is best-effort. A transient DB read error while
    // gathering the transcript for generation must NOT 500 the label — else the rep's retry hits the 409
    // already-has-transcript guard, a hard trap. (Bug found + fixed in adversarial self-review of the xn fix.)
    setAuth("rep1");
    (getSessionTranscript as unknown as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce([]) // pre-append 409 guard passes
      .mockRejectedValueOnce(new Error("transient db read error")); // post-append read for generation throws
    const res = await POST(req(BODY), ctx);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ appended: 3, requested: 3 });
    expect(generateSessionArtifacts).not.toHaveBeenCalled(); // scheduling failed, but the label stands
  });
});

// Audit 2026-11-21 (A21): an uploaded call — every remote call — is scored like a live one (/finalize), or its chip
// sits on "Scoring" for good (stage.ts:37) against the scope's Done-means (01-SCOPE.md:61).
describe("scores an uploaded call (parity with /finalize)", () => {
  const twoLines = () =>
    (getSessionTranscript as unknown as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        { speaker: "agent", text: "Hi, I'm from Acme.", seq: 0 },
        { speaker: "customer", text: "Not interested.", seq: 1 },
      ]);
  it("scores with the owner's own client and skipIfScored, after generation", async () => {
    setAuth("rep1");
    twoLines();
    const res = await POST(req(BODY), ctx);
    expect(res.status).toBe(200);
    await vi.waitFor(() => expect(scoreSession).toHaveBeenCalledTimes(1));
    const [arg] = (scoreSession as unknown as ReturnType<typeof vi.fn>).mock.calls[0] ?? [];
    expect(arg).toMatchObject({ sessionId: "sess1", companyId: "co1", skipIfScored: true });
    // the same client the route's owner check read through (createClient → the signed-in rep)
    expect((arg as { db: { auth: unknown } }).db.auth).toBeDefined();
    const genOrder = (generateSessionArtifacts as unknown as ReturnType<typeof vi.fn>).mock.invocationCallOrder[0]!;
    const scoreOrder = (scoreSession as unknown as ReturnType<typeof vi.fn>).mock.invocationCallOrder[0]!;
    expect(genOrder).toBeLessThan(scoreOrder);
  });
  it("still scores when generation fails (scoring reads the transcript, not the artifacts)", async () => {
    setAuth("rep1");
    twoLines();
    (generateSessionArtifacts as unknown as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error("engine down"));
    const res = await POST(req(BODY), ctx);
    expect(res.status).toBe(200);
    await vi.waitFor(() => expect(scoreSession).toHaveBeenCalledTimes(1));
  });
  // Review round 50: the grading takes the call's pitch_score claim; while a press or another server run grades the
  // call, this one is skipped, not paid for twice.
  it("grades under the call's pitch_score claim, and skips while another run holds it", async () => {
    setAuth("rep1");
    twoLines();
    runClaim.asked = [];
    runClaim.held.add("pitch_score:sess1");
    try {
      const res = await POST(req(BODY), ctx);
      expect(res.status).toBe(200);
      await vi.waitFor(() => expect(runClaim.asked).toEqual([{ key: "pitch_score:sess1", staleMs: (300 + 60) * 1000 }]));
      await new Promise((r) => setTimeout(r, 0));
      expect(scoreSession).not.toHaveBeenCalled();
    } finally {
      runClaim.held.clear();
    }
  });
  it("never scores on the 409 double-write path", async () => {
    setAuth("rep1");
    (getSessionTranscript as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce([
      { speaker: "agent", text: "x", seq: 0 },
      { speaker: "customer", text: "y", seq: 1 },
    ]);
    await POST(req(BODY), ctx);
    expect(scoreSession).not.toHaveBeenCalled();
  });
  it("never scores without a company context", async () => {
    setAuth("rep1");
    (getCurrentCompanyId as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce(null);
    await POST(req(BODY), ctx);
    expect(scoreSession).not.toHaveBeenCalled();
  });
});

describe("spoken_at from the recording's own offsets", () => {
  /**
   * The pace ("speed") skill reads spoken_at and needs three timed agent turns.
   * Every UPLOADED recording had none — the diarizer's per-segment offset was
   * dropped in upload-recording's response, so this route had nothing to write.
   * These pin the repair end to end, because the failure is silent: the label
   * succeeds either way and the skill just says "not enough sessions yet".
   */
  it("joins each offset to the session's start time", async () => {
    (getSession as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
      id: "sess1",
      agentId: "rep1",
      startedAt: "2026-09-10T12:00:00.000Z",
    });
    setAuth("rep1");
    await POST(
      req({
        agentSpeakerId: "spk_A",
        segments: [
          { speakerId: "spk_A", text: "Hi, I'm from Acme.", seq: 0, startSeconds: 0 },
          { speakerId: "spk_B", text: "Not interested.", seq: 1, startSeconds: 4.5 },
          { speakerId: "spk_A", text: "One question?", seq: 2, startSeconds: 9 },
        ],
      }),
      ctx,
    );
    const calls = ((replaceSessionTranscript as unknown as ReturnType<typeof vi.fn>).mock.calls[0]![1] as Array<{ spokenAt: string | null }>).map((c) => [c]);
    expect(calls.map((c) => c[0]!.spokenAt)).toEqual([
      "2026-09-10T12:00:00.000Z",
      "2026-09-10T12:00:04.500Z",
      "2026-09-10T12:00:09.000Z",
    ]);
  });

  it("leaves a segment with no offset unstamped rather than at the start of the call", async () => {
    // Stamping it with the base would make the NEXT turn's gap measure from a
    // time nobody spoke at — a wrong pace, worse than none on a measured skill.
    (getSession as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
      id: "sess1",
      agentId: "rep1",
      startedAt: "2026-09-10T12:00:00.000Z",
    });
    setAuth("rep1");
    await POST(req(BODY), ctx);
    const calls = ((replaceSessionTranscript as unknown as ReturnType<typeof vi.fn>).mock.calls[0]![1] as Array<{ spokenAt: string | null }>).map((c) => [c]);
    expect(calls.every((c) => c[0]!.spokenAt === null)).toBe(true);
  });
});

describe("review 2026-12-15: the first label is one atomic write", () => {
  it("a first label goes through the atomic replace, never line by line, and keeps each voice id", async () => {
    setAuth("rep1");
    const res = await POST(req(BODY), ctx);
    expect(res.status).toBe(200);
    expect(appendTranscriptSegment).not.toHaveBeenCalled();
    const segs = (replaceSessionTranscript as unknown as ReturnType<typeof vi.fn>).mock.calls[0]![1] as Array<{ speakerId: string }>;
    expect(segs.map((x) => x.speakerId)).toEqual(["spk_A", "spk_B", "spk_A"]);
  });
  it("a failed first save is a 500 with nothing kept, so the rep can label again", async () => {
    setAuth("rep1");
    (replaceSessionTranscript as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce({ ok: false, count: 0 });
    const res = await POST(req(BODY), ctx);
    expect(res.status).toBe(500);
    expect(generateSessionArtifacts).not.toHaveBeenCalled();
  });
  it("a tapped voice that isn't in the recording is refused, not saved as an all-customer transcript", async () => {
    setAuth("rep1");
    const res = await POST(req({ ...BODY, agentSpeakerId: "spk_Z" }), ctx);
    expect(res.status).toBe(400);
    expect(replaceSessionTranscript).not.toHaveBeenCalled();
    expect(appendTranscriptSegment).not.toHaveBeenCalled();
  });
});
