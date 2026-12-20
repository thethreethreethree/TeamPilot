import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * `scoreSession` — the single authority for "was this recording scored, and if not, why".
 *
 * WHAT THIS FILE PINS, and why it did not exist until the day it was needed.
 *
 * Every refusal this function returns is a decision it MADE: a huddle, no rep speech, guidance
 * off. It had no top-level try/catch, so everything it did NOT decide — a provider error, a rate
 * limit, a malformed transcript, a Postgres blip — left as an exception instead of a verdict.
 *
 * On 2026-09-24 a manager pressed "Score them all" against 194 real recordings. The drain calls
 * this in a bare loop, so the first recording that threw propagated out of the loop, out of the
 * POST as a 500, and the only thing on screen was "Scoring stopped because the request failed".
 * Nothing was scored. The cause had to be found by reading code, because the screen could not say
 * it.
 *
 * A caller that must wrap this in its own try/catch is a caller re-deriving a decision this
 * function owns (§2.2). So the contract under test is blunt: IT RETURNS AN OUTCOME. It does not
 * throw. Not for a read, not for the LLM, not for the write.
 */

vi.mock("@/lib/data/salesCoach", () => ({
  getSession: vi.fn(),
  getSessionTranscript: vi.fn(),
}));
vi.mock("../generatePitchScore", () => ({ generatePitchScore: vi.fn() }));
vi.mock("../storePitchScore", () => ({ storePitchScore: vi.fn() }));
vi.mock("@/lib/coach/patterns/runDetection", () => ({ runDetection: vi.fn(async () => null) }));
vi.mock("@/lib/coach/remote/session/failures", () => ({ recordSessionFailure: vi.fn(async () => undefined) }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn(() => ({})) }));
vi.mock("@/lib/coach/gamification/notify", () => ({ notifyCallScored: vi.fn(async () => true) }));

import { getSession, getSessionTranscript } from "@/lib/data/salesCoach";
import { generatePitchScore } from "../generatePitchScore";
import { storePitchScore } from "../storePitchScore";
import { runDetection } from "@/lib/coach/patterns/runDetection";
import { notifyCallScored } from "@/lib/coach/gamification/notify";
import { scoreSession, PERMANENT_REFUSALS, REFUSAL_MESSAGE, NOT_SCORED_BY_DESIGN } from "../scoreSession";
import { LlmError, classifyStatus } from "@/lib/llm/errors";

const asMock = (fn: unknown) => fn as ReturnType<typeof vi.fn>;

const DB = {} as never;
const args = { sessionId: "s1", companyId: "co1", db: DB, skipIfScored: true };
/**
 * For tests that must REACH the LLM. `args` sets skipIfScored with an empty `db`, so scoreSession's
 * already-scored lookup (`db.from("pitch_scores")`) throws a TypeError first — which made the original
 * "throwing LLM call" test pass without ever calling the LLM (found 2026-09-25, when a 402 test built on
 * the same args received that TypeError instead of the 402). Every LLM-path test also asserts the call
 * was made, so it cannot pass by failing earlier.
 */
const llmArgs = { ...args, skipIfScored: false };

/** A session that passes every gate, so the only thing under test is the failure being injected. */
const sellingSession = {
  id: "s1",
  sessionKind: "sales",
  agentId: "rep1",
  companyId: "co1",
  guidanceEnabled: true,
};

beforeEach(() => {
  vi.clearAllMocks();
  asMock(getSession).mockResolvedValue(sellingSession);
  asMock(getSessionTranscript).mockResolvedValue([{ speaker: "agent", text: "hello" }]);
});

describe("a call started without the rubric (0565)", () => {
  it("is refused as not_rubric_call, permanent and by design, and never reaches the scorer", async () => {
    asMock(getSession).mockResolvedValue({ ...sellingSession, rubricScored: false });
    const out = await scoreSession(llmArgs);
    expect(out).toMatchObject({ ok: false, reason: "not_rubric_call" });
    expect(generatePitchScore).not.toHaveBeenCalled();
    expect(PERMANENT_REFUSALS.has("not_rubric_call")).toBe(true);
    expect(NOT_SCORED_BY_DESIGN.has("not_rubric_call")).toBe(true);
  });
  it("an ordinary call still reaches the scorer", async () => {
    asMock(getSession).mockResolvedValue({ ...sellingSession, rubricScored: true });
    asMock(generatePitchScore).mockRejectedValue(new Error("boom"));
    await scoreSession(llmArgs);
    expect(generatePitchScore).toHaveBeenCalled();
  });
});

describe("scoreSession returns an outcome instead of throwing", () => {
  it("survives a throwing session read", async () => {
    asMock(getSession).mockRejectedValue(new Error("PostgREST exploded"));
    const out = await scoreSession(args);
    expect(out.ok).toBe(false);
    if (!out.ok) expect(out.reason).toBe("errored");
  });

  it("survives a throwing transcript read", async () => {
    asMock(getSessionTranscript).mockRejectedValue(new Error("transcript blew up"));
    const out = await scoreSession(llmArgs);
    expect(getSessionTranscript).toHaveBeenCalledTimes(1); // it REACHED the transcript read
    expect(out.ok).toBe(false);
    if (!out.ok) expect(out.reason).toBe("errored");
  });

  it("survives a throwing LLM call — the one that actually happened", async () => {
    asMock(generatePitchScore).mockRejectedValue(new Error("429 rate limited"));
    const out = await scoreSession(llmArgs);
    expect(generatePitchScore).toHaveBeenCalledTimes(1); // it REACHED the LLM — see llmArgs
    expect(out.ok).toBe(false);
    if (!out.ok) expect(out.reason).toBe("errored");
  });

  it("survives a throwing write", async () => {
    // The REAL success shape (PitchScoreResult, generatePitchScore.ts:30-40). The original mock had no `ok`,
    // so scoreSession refused at `if (!result.ok)` and never reached the write this test is named for.
    asMock(generatePitchScore).mockResolvedValue({
      ok: true,
      score: { total: 71 },
      elements: [],
      bonuses: [],
      violations: [],
      timestampsUnavailable: false,
    });
    asMock(storePitchScore).mockRejectedValue(new Error("insert failed"));
    const out = await scoreSession(llmArgs);
    expect(storePitchScore).toHaveBeenCalledTimes(1); // it REACHED the write
    expect(out.ok).toBe(false);
    if (!out.ok) expect(out.reason).toBe("errored");
  });

  it("never leaks the exception's text to the caller (CWE-209)", async () => {
    asMock(getSession).mockRejectedValue(new Error("password=hunter2 relation coaching_sessions"));
    const out = await scoreSession(args);
    expect(out.ok).toBe(false);
    if (!out.ok) {
      // The curated sentence, not the exception. A raw `.message` here is how a Postgres error
      // carrying schema and RLS detail reaches a browser.
      expect(out.humanMessage).not.toMatch(/hunter2|relation|coaching_sessions/);
      expect(out.humanMessage).toMatch(/fault on our side/i);
    }
  });

  it("treats `errored` as worth retrying, unlike a huddle or a missing session", () => {
    // A drain that marks a provider blip permanent abandons recordings that would score on the
    // next pass; one that marks a huddle retryable grinds on it forever.
    expect(PERMANENT_REFUSALS.has("errored")).toBe(false);
    expect(PERMANENT_REFUSALS.has("not_a_sales_call")).toBe(true);
    expect(PERMANENT_REFUSALS.has("no_agent_turns")).toBe(true);
  });
});

/**
 * THE ACTUAL OUTAGE (production logs, 2026-09-25): DeepSeek returned 402 "Insufficient Balance" from
 * 2026-09-22 17:00 onward, and every recording came back `errored` — "failed unexpectedly". The error
 * is built with the REAL classifier, so if a 402 ever stops meaning `quota` this fails rather than
 * quietly restating an assumption.
 */
describe("an out-of-credit AI provider", () => {
  const out402 = () =>
    new LlmError({
      kind: classifyStatus(402),
      status: 402,
      provider: "deepseek",
      message: 'DeepSeek API error 402: {"error":{"message":"Insufficient Balance"}}',
    });

  it("is named as an account problem, not an unexpected failure", async () => {
    asMock(generatePitchScore).mockRejectedValue(out402());
    const out = await scoreSession(llmArgs);
    expect(generatePitchScore).toHaveBeenCalledTimes(1);
    expect(out.ok).toBe(false);
    if (!out.ok) {
      expect(out.reason).toBe("provider_out_of_credit");
      expect(out.humanMessage).toMatch(/out of credit/i);
      expect(out.humanMessage).not.toMatch(/Insufficient Balance|402/); // CWE-209: our sentence, not theirs
    }
  });

  it("is worth retrying once the account is topped up", () => {
    expect(PERMANENT_REFUSALS.has("provider_out_of_credit")).toBe(false);
    expect(REFUSAL_MESSAGE.provider_out_of_credit).toMatch(/topped up/i);
  });

  it("does not swallow OTHER provider failures into it", async () => {
    asMock(generatePitchScore).mockRejectedValue(
      new LlmError({ kind: classifyStatus(429), status: 429, provider: "deepseek", message: "rate limited" })
    );
    const out = await scoreSession(llmArgs);
    expect(generatePitchScore).toHaveBeenCalledTimes(1);
    if (!out.ok) expect(out.reason).toBe("errored");
  });
});

/**
 * 2026-09-30. Two causes used to share one `null` and one "could not be saved": the database refusing
 * the write (164 of 164 in production, one missing config row — the system) and the scorer backing no
 * grade with evidence (this grading). A drain stops on the first kind, so they must not be confused.
 */
describe("a failed save says which kind it was", () => {
  const graded = () =>
    asMock(generatePitchScore).mockResolvedValue({
      ok: true,
      score: { total: 71 },
      elements: [],
      bonuses: [],
      violations: [],
      timestampsUnavailable: false,
    });

  it("a database refusal is store_failed, and says the pitch WAS graded and the fault is ours", async () => {
    graded();
    asMock(storePitchScore).mockResolvedValue({ ok: false, cause: "database" });
    const out = await scoreSession(llmArgs);
    expect(out.ok).toBe(false);
    if (!out.ok) {
      expect(out.reason).toBe("store_failed");
      expect(out.humanMessage).toMatch(/graded/i);
      expect(out.humanMessage).toMatch(/fault on our side/i);
    }
  });

  it("a grading with no evidence is no_evidence, not store_failed", async () => {
    graded();
    asMock(storePitchScore).mockResolvedValue({ ok: false, cause: "no_evidence" });
    const out = await scoreSession(llmArgs);
    if (!out.ok) expect(out.reason).toBe("no_evidence");
    expect(out.ok).toBe(false);
  });

  it("neither is permanent: a fixed database or a second grading can succeed", () => {
    expect(PERMANENT_REFUSALS.has("store_failed")).toBe(false);
    expect(PERMANENT_REFUSALS.has("no_evidence")).toBe(false);
  });
});

/**
 * 2026-10-01: DeepSeek stopped answering for hours (timeouts; their status page: degraded performance). Each
 * recording would have come back `errored`, "failed unexpectedly". Built with the real LlmError.
 */
describe("an AI provider that is not answering", () => {
  it.each([
    ["a timeout", "timeout", undefined],
    ["a 503", "server", 503],
    ["unreachable", "network", undefined],
  ] as const)("%s is named as the provider being down, not an unexpected failure", async (_n, kind, status) => {
    asMock(generatePitchScore).mockRejectedValue(new LlmError({ kind, status, provider: "deepseek", message: "raw provider text" }));
    const out = await scoreSession(llmArgs);
    expect(out.ok).toBe(false);
    if (!out.ok) {
      expect(out.reason).toBe("provider_down");
      expect(out.humanMessage).toMatch(/not answering/i);
      expect(out.humanMessage).not.toMatch(/raw provider text/); // CWE-209: our sentence, not theirs
    }
  });

  it("is worth retrying later", () => {
    expect(PERMANENT_REFUSALS.has("provider_down")).toBe(false);
    expect(REFUSAL_MESSAGE.provider_down).toMatch(/try again in a few minutes/i);
  });
});

/** 2026-12-10: the AI key missing or refused read "failed unexpectedly" for every recording. */
describe("an AI key that is missing or refused", () => {
  it.each([
    ["unset", undefined],
    ["a 401", 401],
    ["a 403", 403],
  ] as const)("%s is named as an account setting, not an unexpected failure", async (_n, status) => {
    asMock(generatePitchScore).mockRejectedValue(new LlmError({ kind: "auth", status, provider: "deepseek", message: "raw provider text" }));
    const out = await scoreSession(llmArgs);
    expect(out.ok).toBe(false);
    if (!out.ok) {
      expect(out.reason).toBe("provider_key");
      expect(out.humanMessage).toMatch(/account setting/i);
      expect(out.humanMessage).not.toMatch(/raw provider text/);
    }
  });

  it("is not permanent: setting the key lets the next press work", () => {
    expect(PERMANENT_REFUSALS.has("provider_key")).toBe(false);
  });
});

/**
 * 2026-11-23. Pattern Interrupt is Sales Coach, which is in-person only (decision of 2026-11-22). A phone or
 * video call is scored on its own rubric and must not open Sales Coach patterns.
 */
describe("pattern detection runs for in-person calls only", () => {
  const scoredAndStored = () => {
    asMock(generatePitchScore).mockResolvedValue({
      ok: true,
      score: { total: 71 },
      elements: [],
      bonuses: [],
      violations: [],
      timestampsUnavailable: false,
    });
    asMock(storePitchScore).mockResolvedValue({ ok: true, pitchId: "p1" });
  };

  it("runs after an in-person score (and for a session with no context, which is in person)", async () => {
    for (const context of ["in_person", undefined]) {
      vi.clearAllMocks();
      asMock(getSession).mockResolvedValue({ ...sellingSession, context });
      asMock(getSessionTranscript).mockResolvedValue([{ speaker: "agent", text: "hello" }]);
      scoredAndStored();
      const out = await scoreSession(llmArgs);
      expect(out.ok).toBe(true);
      expect(runDetection).toHaveBeenCalledTimes(1);
    }
  });

  it("does not run after a phone or video score", async () => {
    for (const context of ["phone", "video"]) {
      vi.clearAllMocks();
      asMock(getSession).mockResolvedValue({ ...sellingSession, context });
      asMock(getSessionTranscript).mockResolvedValue([{ speaker: "agent", text: "hello" }]);
      scoredAndStored();
      const out = await scoreSession(llmArgs);
      expect(out.ok).toBe(true);
      expect(generatePitchScore).toHaveBeenCalledTimes(1);
      expect(runDetection).not.toHaveBeenCalled();
    }
  });
});

/** F15.13 (0332): the rep is told when a phone/video call's score lands; door pitches are not notified. */
describe("the rep is told their call is scored", () => {
  const scored = () => {
    asMock(generatePitchScore).mockResolvedValue({ ok: true, score: { total: 82.6 }, elements: [], bonuses: [], violations: [], timestampsUnavailable: false });
    asMock(storePitchScore).mockResolvedValue({ ok: true, pitchId: "p1" });
  };
  it("phone and video: one notice with the total", async () => {
    for (const context of ["phone", "video"]) {
      vi.clearAllMocks();
      asMock(getSession).mockResolvedValue({ ...sellingSession, context });
      asMock(getSessionTranscript).mockResolvedValue([{ speaker: "agent", text: "hello" }]);
      scored();
      expect((await scoreSession(llmArgs)).ok).toBe(true);
      expect(notifyCallScored).toHaveBeenCalledWith({ companyId: "co1", sessionId: "s1", total: 82.6 });
    }
  });
  it("in person (a door pitch): no notice", async () => {
    asMock(getSession).mockResolvedValue({ ...sellingSession, context: "in_person" });
    scored();
    expect((await scoreSession(llmArgs)).ok).toBe(true);
    expect(notifyCallScored).not.toHaveBeenCalled();
  });
  it("a refused score: no notice", async () => {
    asMock(getSession).mockResolvedValue({ ...sellingSession, context: "phone" });
    asMock(generatePitchScore).mockResolvedValue({ ok: true, score: { total: 50 }, elements: [], bonuses: [], violations: [], timestampsUnavailable: false });
    asMock(storePitchScore).mockResolvedValue({ ok: false, cause: "write" });
    expect((await scoreSession(llmArgs)).ok).toBe(false);
    expect(notifyCallScored).not.toHaveBeenCalled();
  });
});
