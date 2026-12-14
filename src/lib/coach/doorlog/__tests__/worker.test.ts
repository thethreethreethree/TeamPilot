import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Pitch-processing worker — the GATE for F4 (audit 2026-08-18): a retry after an analyze-stage failure
 * must NOT re-run the paid ElevenLabs STT. Transcription is gated on transcript-EXISTENCE, not the
 * volatile claim-time status, so a pitch that already has a transcript skips straight to analysis.
 */
const scripts: Record<string, unknown> = {};
// A read that FAILS (table:cols → error message).
const readErrors: Record<string, string> = {};

function fakeChain(table: string) {
  const chain: Record<string, unknown> = { __cols: "" };
  chain.select = (cols: string) => {
    (chain as { __cols: string }).__cols = cols;
    return chain;
  };
  for (const m of ["eq", "in", "lte", "order", "limit", "update"]) chain[m] = () => chain;
  chain.upsert = async () => ({ error: null });
  chain.maybeSingle = async () => {
    const key = `${table}:${(chain as { __cols: string }).__cols}`;
    if (readErrors[key]) return { data: null, error: { message: readErrors[key] } };
    return { data: scripts[key] ?? null, error: null };
  };
  return chain;
}

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({ from: (table: string) => fakeChain(table) }),
}));
vi.mock("@sentry/nextjs", () => ({ captureException: vi.fn(), captureMessage: vi.fn() }));
// RSS Phase 25: the worker calls transcribeSpeechTimed; it delegates to the transcribeSpeech mock so every existing
// expectation on transcribeSpeech still counts the real calls. `wordsNext` feeds Scribe-style words to one call.
const sttWords = vi.hoisted(() => ({ next: [] as Array<{ text: string; start: number | null; end: number | null; type: string }> }));
vi.mock("@/lib/care/voice/elevenlabs", () => {
  const transcribeSpeech = vi.fn(async (_a: unknown) => "fresh transcript");
  class SttUnavailableError extends Error {
    readonly status: number | null;
    constructor(message: string, status: number | null) {
      super(message);
      this.status = status;
    }
  }
  return {
    transcribeSpeech,
    SttUnavailableError,
    transcribeSpeechTimed: vi.fn(async (a: unknown) => {
      const text = await transcribeSpeech(a);
      const words = sttWords.next;
      sttWords.next = [];
      return { text, words };
    }),
  };
});
vi.mock("@/lib/storage/assets", () => ({
  // Default: a VALID-header webm recording (EBML magic) so it passes the worker's playable-container guard and
  // reaches STT. Tests that need an empty/unplayable/bad-concat recording override this per-case.
  downloadAssetBytes: vi.fn(async () => ({ ok: true, bytes: Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 1, 2, 3, 4]), contentType: "audio/webm" })),
}));
vi.mock("@/lib/coach/doorlog/analyze", () => ({
  ANALYSIS_PROMPT_VERSION: "v1",
  analyzePitch: vi.fn(async () => ({ summary: "ok", strengths: [], improvements: [], scores: {}, model: "deepseek-v4-flash" })),
}));
vi.mock("@/lib/data/doorlog", () => ({
  writePitchTranscript: vi.fn(async () => {}),
  writePitchAnalysis: vi.fn(async () => {}),
  setPitchStatus: vi.fn(async () => {}),
  claimPitchesToProcess: vi.fn(async () => []),
  // Won the lease by default; the lease advances attempts (H2), so return the incremented count.
  claimPitchForProcessing: vi.fn(async (_id: string, current = 0) => ({ won: true, attempts: current + 1 })),
}));
// after() runs the callback synchronously here so the completion-path rollup kick is observable.
vi.mock("next/server", () => ({ after: (fn: () => unknown) => fn() }));
vi.mock("../rollupWorker", () => ({ rollupRep: vi.fn(async () => {}) }));

import { transcribeSpeech, SttUnavailableError } from "@/lib/care/voice/elevenlabs";
import { downloadAssetBytes } from "@/lib/storage/assets";
import { writePitchAnalysis, writePitchTranscript, setPitchStatus, claimPitchForProcessing } from "@/lib/data/doorlog";
import { analyzePitch } from "@/lib/coach/doorlog/analyze";
import { rollupRep } from "../rollupWorker";
import { processPitch, QUOTA_RETRY_MS, OUTAGE_RETRY_MS, OUTAGE_GRACE_MS, withinOutageGrace } from "../worker";
import { LlmError, classifyStatus } from "@/lib/llm/errors";
import { OPEN_AFTER, _resetProviderHealth, assertProviderAvailable, recordProviderResult } from "@/lib/llm/providerHealth";
import { MAX_PITCH_ATTEMPTS } from "../retryBackoff";

/** Did any setPitchStatus call mark this pitch terminally failed with a message matching `re`? */
function failedWith(re: RegExp): boolean {
  return vi.mocked(setPitchStatus).mock.calls.some(
    ([a]) => a?.status === "failed" && re.test(String(a?.error ?? "")),
  );
}

const PITCH = {
  id: "p1",
  company_id: "co1",
  rep_id: "rep1",
  audio_path: "co1/2026/08/p1.webm",
  status: "uploading" as const,
  attempts: 0,
};

beforeEach(() => {
  vi.clearAllMocks();
  for (const k of Object.keys(scripts)) delete scripts[k];
  for (const k of Object.keys(readErrors)) delete readErrors[k];
  // Both tests need the analyze inputs available.
  scripts["pitch_transcripts:text, lines"] = { text: "the pitch transcript" };
  scripts["pitches:duration_ms, door_knocks!inner(outcome)"] = {
    duration_ms: 5000,
    door_knocks: { outcome: "sold" },
  };
});

describe("processPitch — F4 skip-transcribe-if-exists", () => {
  it("SKIPS ElevenLabs STT when a transcript already exists (no re-spend on an analyze retry)", async () => {
    scripts["pitch_transcripts:pitch_id"] = { pitch_id: "p1" }; // transcript already exists
    await processPitch({ ...PITCH });
    expect(transcribeSpeech).not.toHaveBeenCalled(); // THE GATE
    expect(writePitchAnalysis).toHaveBeenCalledTimes(1); // still analyzes
  });

  it("runs STT when there is NO transcript yet", async () => {
    scripts["pitch_transcripts:pitch_id"] = null; // no transcript
    await processPitch({ ...PITCH });
    expect(transcribeSpeech).toHaveBeenCalledTimes(1);
  });

  // Audit 2026-08-19: the route's fire-and-forget kick AND the cron sweep both reach processPitch; without an
  // atomic claim both read "no transcript yet" and each run the paid STT + LLM. The loser of the lease must spend
  // nothing.
  it("does NO paid work when it loses the atomic claim (double-processing prevented)", async () => {
    scripts["pitch_transcripts:pitch_id"] = null; // no transcript — would otherwise transcribe
    vi.mocked(claimPitchForProcessing).mockResolvedValueOnce({ won: false, attempts: 0 }); // another worker owns it
    await processPitch({ ...PITCH });
    expect(transcribeSpeech).not.toHaveBeenCalled();
    expect(writePitchAnalysis).not.toHaveBeenCalled();
  });
});

describe("processPitch — H1: empty/silent audio never fabricates a 'complete' analysis (founder 2026-08-22)", () => {
  it("STT returns no words → terminal 'No speech detected', NEVER analyzed or written complete", async () => {
    scripts["pitch_transcripts:pitch_id"] = null; // no transcript yet → runs STT
    vi.mocked(transcribeSpeech).mockResolvedValueOnce("   "); // silence → empty transcript
    await processPitch({ ...PITCH });
    expect(failedWith(/no speech was detected/i)).toBe(true);
    expect(writePitchTranscript).not.toHaveBeenCalled(); // no empty transcript persisted
    expect(analyzePitch).not.toHaveBeenCalled(); // NEVER analyze empty input
    expect(writePitchAnalysis).not.toHaveBeenCalled(); // and NEVER a hollow 'complete'
  });

  it("a 0-byte / empty audio download → terminal 'No audio', never sent to STT", async () => {
    scripts["pitch_transcripts:pitch_id"] = null;
    vi.mocked(downloadAssetBytes).mockResolvedValueOnce({ ok: true, bytes: Buffer.alloc(0), contentType: "audio/webm" });
    await processPitch({ ...PITCH });
    expect(failedWith(/no audio was captured/i)).toBe(true);
    expect(transcribeSpeech).not.toHaveBeenCalled(); // empty Buffer is truthy — the LENGTH guard catches it
    expect(analyzePitch).not.toHaveBeenCalled();
  });

  // Ground truth 2026-08-25: a near-empty capture on the single-blob fallback produced a NON-empty but unplayable
  // 5-byte webm Cues stub (head 1c53bb6b, no valid container header). It passed the length guard and was sent to
  // STT → ElevenLabs "invalid_audio/corrupted" — a misleading error for what is really an EMPTY capture.
  it("a NON-empty but HEADERLESS recording (unplayable stub) → honest terminal, never sent to STT", async () => {
    scripts["pitch_transcripts:pitch_id"] = null;
    vi.mocked(downloadAssetBytes).mockResolvedValueOnce({ ok: true, bytes: Buffer.from([0x1c, 0x53, 0xbb, 0x6b, 0x80]), contentType: "audio/webm" });
    await processPitch({ ...PITCH });
    expect(failedWith(/empty or unplayable/i)).toBe(true); // the TRUE cause, not a relayed "corrupted"
    expect(transcribeSpeech).not.toHaveBeenCalled(); // no wasted STT on an unplayable file
    expect(analyzePitch).not.toHaveBeenCalled();
  });

  // Measured 2026-09-10: STT does not return "" for a silent recording — it returns "[clicking]" or
  // "[outro jingle]". 28 of 73 stored transcripts are exactly this, all 28 were analyzed, and one
  // ("[typing]") was graded tone 85. The .trim() guard above cannot see it; transcriptHasSpeech can.
  it("STT returns a SOUND EVENT ('[clicking]') → same terminal, never analyzed", async () => {
    scripts["pitch_transcripts:pitch_id"] = null;
    vi.mocked(transcribeSpeech).mockResolvedValueOnce("[clicking]"); // verbatim, 8 rows in production
    await processPitch({ ...PITCH });
    expect(failedWith(/no speech was detected/i)).toBe(true);
    expect(writePitchTranscript).not.toHaveBeenCalled();
    expect(analyzePitch).not.toHaveBeenCalled();
    expect(writePitchAnalysis).not.toHaveBeenCalled(); // the 85-for-typing row is what this prevents
  });

  it("a transcript that MIXES an annotation with real speech is still a pitch, and IS analyzed", async () => {
    scripts["pitch_transcripts:pitch_id"] = null;
    vi.mocked(transcribeSpeech).mockResolvedValueOnce("[background noise] Hi, I'm John from Elostate.");
    await processPitch({ ...PITCH });
    expect(failedWith(/no speech was detected/i)).toBe(false);
    expect(writePitchTranscript).toHaveBeenCalled();
    expect(analyzePitch).toHaveBeenCalled(); // the guard must not cost a real pitch its coaching
  });

  it("a FAILED transcript read is not an empty transcript: never marked No speech (review 2026-12-14)", async () => {
    scripts["pitch_transcripts:pitch_id"] = { pitch_id: "p1" };
    readErrors["pitch_transcripts:text, lines"] = "connection reset";
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    await processPitch({ ...PITCH });
    err.mockRestore();
    expect(failedWith(/no speech was detected/i)).toBe(false);
    expect(analyzePitch).not.toHaveBeenCalled();
  });

  it("a FAILED transcript-existence read does not re-run paid speech-to-text", async () => {
    readErrors["pitch_transcripts:pitch_id"] = "connection reset";
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    await processPitch({ ...PITCH });
    err.mockRestore();
    expect(transcribeSpeech).not.toHaveBeenCalled();
  });

  it("a FAILED outcome read does not score the pitch as outcome unknown", async () => {
    scripts["pitch_transcripts:pitch_id"] = { pitch_id: "p1" };
    readErrors["pitches:duration_ms, door_knocks!inner(outcome)"] = "connection reset";
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    await processPitch({ ...PITCH });
    err.mockRestore();
    expect(analyzePitch).not.toHaveBeenCalled();
    expect(writePitchAnalysis).not.toHaveBeenCalled();
  });

  it("a previously-persisted EMPTY transcript is not analyzed either (defense-in-depth)", async () => {
    scripts["pitch_transcripts:pitch_id"] = { pitch_id: "p1" }; // transcript row exists → skip STT
    scripts["pitch_transcripts:text, lines"] = { text: "   " }; // …but it is empty
    await processPitch({ ...PITCH });
    expect(failedWith(/no speech was detected/i)).toBe(true);
    expect(analyzePitch).not.toHaveBeenCalled();
    expect(writePitchAnalysis).not.toHaveBeenCalled();
  });

  it("a previously-persisted SOUND-EVENT transcript is not analyzed either — the 28 stored rows, if reprocessed", async () => {
    scripts["pitch_transcripts:pitch_id"] = { pitch_id: "p1" };
    scripts["pitch_transcripts:text, lines"] = { text: "[outro jingle]" }; // verbatim, 5 rows in production
    await processPitch({ ...PITCH });
    expect(failedWith(/no speech was detected/i)).toBe(true);
    expect(analyzePitch).not.toHaveBeenCalled();
    expect(writePitchAnalysis).not.toHaveBeenCalled();
  });
});

describe("processPitch — H2: a crash/timeout loop terminalises instead of processing forever (founder 2026-08-22)", () => {
  it("does NO paid work and marks 'failed' when the lease shows attempts already PAST the ceiling (poison pitch)", async () => {
    scripts["pitch_transcripts:pitch_id"] = null; // would otherwise transcribe
    // A prior run hard-crashed (serverless timeout/OOM) without hitting the catch, so only the lease advanced
    // attempts — now the claim returns a count past MAX_PITCH_ATTEMPTS (5).
    vi.mocked(claimPitchForProcessing).mockResolvedValueOnce({ won: true, attempts: 6 });
    await processPitch({ ...PITCH, attempts: 5 });
    expect(failedWith(/timeout or crash prevented completion/i)).toBe(true);
    expect(transcribeSpeech).not.toHaveBeenCalled(); // spent nothing — it just crashes again
    expect(analyzePitch).not.toHaveBeenCalled();
  });

  it("a thrown error at the ceiling terminalises with the lease-set count (no double-increment)", async () => {
    scripts["pitch_transcripts:pitch_id"] = { pitch_id: "p1" }; // has transcript → straight to analyze
    vi.mocked(claimPitchForProcessing).mockResolvedValueOnce({ won: true, attempts: 5 }); // 5th (final) real try
    vi.mocked(analyzePitch).mockRejectedValueOnce(new Error("brain down"));
    await processPitch({ ...PITCH, attempts: 4 });
    // Terminal message names 5 (the lease count), NOT 6 — the catch must not re-increment.
    expect(failedWith(/after 5 attempts: brain down/i)).toBe(true);
  });
});

describe("a transient failure resumes at the status the pitch was ACTUALLY at", () => {
  /**
   * `claimPitchesToProcess` selects `.in("status", ["uploading", "recorded", "transcribing",
   * "analyzing"])` — FOUR values. The transient-failure branch wrote the current status back
   * through a cast asserting THREE of them, with `recorded` excluded, and `setPitchStatus` typed
   * its parameter as five of the column's six values, also without `recorded`.
   *
   * Nothing broke: the value was only passed through, and `recorded` is legal in the column. That
   * is exactly why it is worth pinning — the types said a value was impossible while the runtime
   * depended on it arriving. Found sweeping the class behind the `rejected_bonus` blank tab
   * (docs/tbc/2026-09-24-rejected-bonus-blank-tab), where the same shape had a switch on the far
   * side of it and took a manager's whole screen down.
   */
  it("writes 'recorded' back, rather than a status it was never at", async () => {
    scripts["pitch_transcripts:pitch_id"] = { pitch_id: "p1" };
    vi.mocked(writePitchAnalysis).mockRejectedValueOnce(new Error("analysis upsert failed: deadlock"));
    await processPitch({ ...PITCH, status: "recorded" });
    const backoff = vi
      .mocked(setPitchStatus)
      .mock.calls.find(([a]) => a?.runAfter !== undefined && a?.status !== "failed");
    expect(backoff?.[0]?.status).toBe("recorded");
  });
});

describe("processPitch — H3: a failed derived-table write is NEVER dressed as 'complete' (founder 2026-08-22)", () => {
  it("when writePitchAnalysis throws, the pitch does NOT reach 'complete' (retries instead)", async () => {
    scripts["pitch_transcripts:pitch_id"] = { pitch_id: "p1" }; // has transcript → straight to analyze
    vi.mocked(writePitchAnalysis).mockRejectedValueOnce(new Error("analysis upsert failed: deadlock"));
    await processPitch({ ...PITCH }); // claim default → attempts 1 → transient, backs off
    // Never a hollow complete; the catch routes it to a (non-terminal) backoff for the cron to re-claim.
    const completeCalls = vi.mocked(setPitchStatus).mock.calls.filter(([a]) => a?.status === "complete");
    expect(completeCalls).toHaveLength(0);
  });
});

// A recording stitched BEFORE the 2026-08-25 mp4-reseam fix may be a bad concat of two init segments (the shape
// ElevenLabs rejects as "corrupted"). Its chunks are purged, so a re-stitch can't help — but the cached bad file
// can be split at the second init and its valid FIRST segment transcribed. The recovery runs ONLY after STT has
// already rejected the full buffer, so it can never harm a good recording.
describe("processPitch — bad-concat recovery: salvage the first segment when STT rejects a two-init file", () => {
  const EBML = [0x1a, 0x45, 0xdf, 0xa3];
  const badConcat = Buffer.from([...EBML, 1, 2, 3, 4, ...EBML, 5, 6, 7, 8]); // second init @ byte 8
  const singleCorrupt = Buffer.from([...EBML, 1, 2, 3, 4, 5, 6]); // one recording, no second init

  it("retries STT with the truncated first segment and SUCCEEDS — pitch is not failed", async () => {
    scripts["pitch_transcripts:pitch_id"] = null; // no transcript → runs STT
    vi.mocked(downloadAssetBytes).mockResolvedValueOnce({ ok: true, bytes: badConcat, contentType: "audio/webm" });
    vi.mocked(transcribeSpeech)
      .mockRejectedValueOnce(new Error("ElevenLabs STT failed: 400 invalid_audio — File is corrupted"))
      .mockResolvedValueOnce("recovered transcript from the first segment");
    await processPitch({ ...PITCH });
    expect(transcribeSpeech).toHaveBeenCalledTimes(2); // full buffer rejected → retry with the salvaged head
    const firstLen = (vi.mocked(transcribeSpeech).mock.calls[0]?.[0].audio as Buffer).length;
    const secondLen = (vi.mocked(transcribeSpeech).mock.calls[1]?.[0].audio as Buffer).length;
    expect(secondLen).toBe(8); // truncated to the first init segment (bytes 0..8)
    expect(secondLen).toBeLessThan(firstLen);
    expect(writePitchTranscript).toHaveBeenCalledTimes(1); // the recovered text is persisted
    expect(failedWith(/corrupted|invalid_audio/i)).toBe(false); // NOT failed — it recovered
  });

  it("does NOT retry when the rejected audio has no second init (a genuine single-recording corruption)", async () => {
    scripts["pitch_transcripts:pitch_id"] = null;
    vi.mocked(downloadAssetBytes).mockResolvedValueOnce({ ok: true, bytes: singleCorrupt, contentType: "audio/webm" });
    vi.mocked(transcribeSpeech).mockRejectedValueOnce(new Error("ElevenLabs STT failed: 400 invalid_audio"));
    await processPitch({ ...PITCH }); // attempts 1 → transient, backs off (not terminal)
    expect(transcribeSpeech).toHaveBeenCalledTimes(1); // nothing to salvage → no wasted second call
    expect(writePitchTranscript).not.toHaveBeenCalled();
  });
});

// 2026-08-25 latency fix: a permanent failure (bad audio content / missing config) must terminalise on the FIRST
// attempt, not churn the full 5-attempt backoff (~minutes) — that churn was inflating the after-pitch average.
describe("processPitch — permanent failures terminalise immediately, transient ones still retry", () => {
  it("a permanent error (missing brain config) → terminal 'failed' NOW, no retry backoff", async () => {
    scripts["pitch_transcripts:pitch_id"] = { pitch_id: "p1" }; // has transcript → straight to analyze
    vi.mocked(analyzePitch).mockRejectedValueOnce(new Error("No brain row for company co1. Ensure the companies_ table…"));
    await processPitch({ ...PITCH }); // claim default → attempts 1 (well below MAX 5)
    expect(failedWith(/no brain row/i)).toBe(true); // terminal on attempt 1, not after 5
    const backoffCalls = vi.mocked(setPitchStatus).mock.calls.filter(([a]) => a?.status !== "failed" && a?.runAfter);
    expect(backoffCalls).toHaveLength(0); // NOT a transient backoff
  });

  it("a TRANSIENT error still backs off for a retry (not terminalised early)", async () => {
    scripts["pitch_transcripts:pitch_id"] = { pitch_id: "p1" };
    vi.mocked(analyzePitch).mockRejectedValueOnce(new Error("analysis returned no result (empty/malformed) — retryable"));
    await processPitch({ ...PITCH }); // attempts 1 → transient → backoff, NOT terminal
    const terminalCalls = vi.mocked(setPitchStatus).mock.calls.filter(([a]) => a?.status === "failed");
    expect(terminalCalls).toHaveLength(0); // not terminalised
    const backoffCalls = vi.mocked(setPitchStatus).mock.calls.filter(([a]) => a?.runAfter);
    expect(backoffCalls.length).toBeGreaterThan(0); // backed off for the cron to re-claim
  });
});

describe("processPitch — the Next Door focus rollup fires on completion (founder 2026-08-22, 'never again')", () => {
  it("kicks the rep's pattern rollup after a pitch completes — so the focus generates without relying on the cron", async () => {
    scripts["pitch_transcripts:pitch_id"] = { pitch_id: "p1" }; // has transcript → straight to a clean complete
    await processPitch({ ...PITCH });
    expect(writePitchAnalysis).toHaveBeenCalledTimes(1); // it completed
    expect(rollupRep).toHaveBeenCalledTimes(1); // …and the rollup was kicked on the completion path
    expect(vi.mocked(rollupRep).mock.calls[0]?.[0]).toMatchObject({ companyId: "co1", repId: "rep1" });
  });

  it("does NOT kick the rollup when the pitch FAILS (empty transcript) — no focus refresh on a non-completion", async () => {
    scripts["pitch_transcripts:pitch_id"] = null;
    vi.mocked(transcribeSpeech).mockResolvedValueOnce(""); // empty → terminal failed, never completes
    await processPitch({ ...PITCH });
    expect(failedWith(/no speech was detected/i)).toBe(true);
    expect(rollupRep).not.toHaveBeenCalled();
  });
});

/**
 * 2026-09-25, from production's logs: the DeepSeek balance ran out at 2026-09-22 17:00 and every analysis
 * returned 402. Each pitch spent its five attempts on an error no retry could fix and was marked terminal
 * `failed`, so a top-up would not have recovered one of them. The error is built with the REAL classifier.
 */
describe("processPitch — an out-of-credit AI provider never kills a pitch", () => {
  const out402 = () =>
    new LlmError({ kind: classifyStatus(402), status: 402, provider: "deepseek", message: "DeepSeek API error 402: Insufficient Balance" });
  // The LAST attempt: an ordinary error here is terminal.
  const lastAttempt = { ...PITCH, attempts: MAX_PITCH_ATTEMPTS - 1 };

  it("defers it on the final attempt instead of marking it failed, and gives the attempt back", async () => {
    vi.mocked(analyzePitch).mockRejectedValueOnce(out402());
    const before = Date.now();
    await processPitch(lastAttempt);
    expect(analyzePitch).toHaveBeenCalledTimes(1); // it REACHED the AI call
    expect(failedWith(/./)).toBe(false);
    const last = vi.mocked(setPitchStatus).mock.calls.at(-1)?.[0];
    expect(last?.status).toBe(lastAttempt.status); // resumes where it stopped
    expect(last?.attempts).toBe(MAX_PITCH_ATTEMPTS - 1); // the lease's +1 was given back
    const due = last?.runAfter?.getTime() ?? 0;
    expect(due - before).toBeGreaterThanOrEqual(QUOTA_RETRY_MS - 1000);
  });

  it("CONTROL: a request-level provider error on the same attempt is still terminal", async () => {
    vi.mocked(analyzePitch).mockRejectedValueOnce(
      new LlmError({ kind: classifyStatus(400), status: 400, provider: "deepseek", message: "bad request" })
    );
    await processPitch(lastAttempt);
    expect(failedWith(/Processing failed after/)).toBe(true);
  });

  it("survives an outage of any length — ten sweeps, never terminal", async () => {
    let attempts = lastAttempt.attempts;
    for (let i = 0; i < 10; i++) {
      vi.mocked(analyzePitch).mockRejectedValueOnce(out402());
      await processPitch({ ...lastAttempt, attempts });
      attempts = vi.mocked(setPitchStatus).mock.calls.at(-1)?.[0]?.attempts ?? attempts;
    }
    expect(failedWith(/./)).toBe(false);
    expect(attempts).toBe(MAX_PITCH_ATTEMPTS - 1);
  });
});


/**
 * 2026-10-01: DeepSeek stopped answering for hours (timeouts, their status page: degraded performance). A pitch's
 * five attempts last about 3.5 minutes, so every pitch recorded during it would have been terminal `failed`.
 * Founder, picker 2026-10-02: "DeepSeek only, fail fast ... pitches wait in the queue until DeepSeek returns".
 */
describe("processPitch — an AI provider outage never kills a recent pitch", () => {
  const recent = () => new Date(Date.now() - 60_000).toISOString();
  const lastAttempt = { ...PITCH, attempts: MAX_PITCH_ATTEMPTS - 1, created_at: recent() };
  const timeout = () =>
    new LlmError({ kind: "timeout", provider: "deepseek", message: "Request to deepseek timed out after 45000ms", retryable: false });
  const http = (status: number) =>
    new LlmError({ kind: classifyStatus(status), status, provider: "deepseek", message: `DeepSeek API error ${status}` });

  beforeEach(() => _resetProviderHealth());

  it.each([
    ["a timeout", timeout],
    ["a 500", () => http(500)],
    ["a 503", () => http(503)],
    ["a provider 504", () => http(504)],
  ])("%s on the final attempt defers it and gives the attempt back", async (_n, make) => {
    vi.mocked(analyzePitch).mockRejectedValueOnce(make());
    const before = Date.now();
    await processPitch(lastAttempt);
    expect(failedWith(/./)).toBe(false);
    const last = vi.mocked(setPitchStatus).mock.calls.at(-1)?.[0];
    expect(last?.status).toBe(lastAttempt.status);
    expect(last?.attempts).toBe(MAX_PITCH_ATTEMPTS - 1);
    const due = (last?.runAfter?.getTime() ?? 0) - before;
    expect(due).toBeGreaterThanOrEqual(OUTAGE_RETRY_MS - 1000);
    expect(due).toBeLessThan(QUOTA_RETRY_MS); // shorter than the billing wait
  });

  // 2026-12-10: the AI key missing (DEEPSEEK_API_KEY unset throws kind "auth" before any request) or refused (401/403).
  it.each([
    ["the key unset", () => new LlmError({ kind: "auth", provider: "deepseek", message: "DEEPSEEK_API_KEY not set." })],
    ["a 401", () => http(401)],
    ["a 403", () => http(403)],
  ])("%s on the final attempt defers it and gives the attempt back", async (_n, make) => {
    vi.mocked(analyzePitch).mockRejectedValueOnce(make());
    await processPitch(lastAttempt);
    expect(failedWith(/./)).toBe(false);
    const last = vi.mocked(setPitchStatus).mock.calls.at(-1)?.[0];
    expect(last?.attempts).toBe(MAX_PITCH_ATTEMPTS - 1);
  });

  it("BOUND: a refused key on a pitch older than the grace spends its attempt as before", async () => {
    const old = new Date(Date.now() - OUTAGE_GRACE_MS - 60_000).toISOString();
    vi.mocked(analyzePitch).mockRejectedValueOnce(http(401));
    await processPitch({ ...lastAttempt, created_at: old });
    expect(failedWith(/Processing failed after/)).toBe(true);
  });

  it("the breaker's own fail-fast error defers it too (one verdict for both)", async () => {
    for (let i = 0; i < OPEN_AFTER; i++) recordProviderResult("deepseek", timeout());
    let skipped: unknown;
    try {
      assertProviderAvailable("deepseek");
    } catch (e) {
      skipped = e;
    }
    expect(skipped).toBeInstanceOf(LlmError);
    vi.mocked(analyzePitch).mockRejectedValueOnce(skipped);
    await processPitch(lastAttempt);
    expect(failedWith(/./)).toBe(false);
    expect(vi.mocked(setPitchStatus).mock.calls.at(-1)?.[0]?.attempts).toBe(MAX_PITCH_ATTEMPTS - 1);
  });

  it("survives a long outage: thirty sweeps, never terminal", async () => {
    let attempts = lastAttempt.attempts;
    for (let i = 0; i < 30; i++) {
      vi.mocked(analyzePitch).mockRejectedValueOnce(timeout());
      await processPitch({ ...lastAttempt, attempts });
      attempts = vi.mocked(setPitchStatus).mock.calls.at(-1)?.[0]?.attempts ?? attempts;
    }
    expect(failedWith(/./)).toBe(false);
    expect(attempts).toBe(MAX_PITCH_ATTEMPTS - 1);
  });

  it("BOUND: a pitch older than the grace spends its attempt as before (no retrying forever)", async () => {
    const old = new Date(Date.now() - OUTAGE_GRACE_MS - 60_000).toISOString();
    vi.mocked(analyzePitch).mockRejectedValueOnce(timeout());
    await processPitch({ ...lastAttempt, created_at: old });
    expect(failedWith(/Processing failed after/)).toBe(true);
  });

  it("BOUND: a pitch with no creation time spends its attempt as before", async () => {
    vi.mocked(analyzePitch).mockRejectedValueOnce(timeout());
    await processPitch({ ...lastAttempt, created_at: undefined });
    expect(failedWith(/Processing failed after/)).toBe(true);
  });

  it("an outage on an EARLY attempt also gives the attempt back (not just the last)", async () => {
    vi.mocked(analyzePitch).mockRejectedValueOnce(http(503));
    await processPitch({ ...PITCH, attempts: 0, created_at: recent() }); // lease → 1
    expect(vi.mocked(setPitchStatus).mock.calls.at(-1)?.[0]?.attempts).toBe(0);
  });

  it("a speech-to-text failure is not an AI outage: it still backs off and spends the attempt", async () => {
    scripts["pitch_transcripts:pitch_id"] = null;
    vi.mocked(transcribeSpeech).mockRejectedValueOnce(new Error("ElevenLabs STT failed: 503"));
    await processPitch(lastAttempt);
    expect(failedWith(/Processing failed after/)).toBe(true);
  });
});

describe("withinOutageGrace", () => {
  const now = Date.parse("2026-10-02T04:00:00Z");
  it.each([
    ["2026-10-02T03:00:00Z", true],
    ["2026-10-01T04:00:01Z", true],
    ["2026-10-01T04:00:00Z", false],
    ["2026-09-30T00:00:00Z", false],
    [undefined, false],
    ["not a date", false],
  ] as const)("%s → %s", (createdAt, expected) => {
    expect(withinOutageGrace(createdAt, now)).toBe(expected);
  });
});

/** 2026-10-03: every production analysis said model "brain", the worker's literal, not the model that wrote it. */
describe("processPitch — an analysis records the model that wrote it", () => {
  it("stores the analysis under the model analyzePitch reports", async () => {
    scripts["pitch_transcripts:pitch_id"] = { pitch_id: "p1" };
    await processPitch({ ...PITCH });
    expect(vi.mocked(writePitchAnalysis).mock.calls[0]?.[0]).toMatchObject({ model: "deepseek-v4-flash" });
    expect(vi.mocked(writePitchAnalysis).mock.calls[0]?.[0]?.model).not.toBe("brain");
  });
});


/**
 * 2026-12-10: an ElevenLabs outage or a lapsed balance failed every pitch recorded during it within ~3.5 minutes, and
 * restoring the account brought none back. Speech-to-text being unavailable now defers like an AI outage.
 */
describe("processPitch — speech-to-text being unavailable never kills a recent pitch", () => {
  const recent = () => new Date(Date.now() - 60_000).toISOString();
  const lastAttempt = { ...PITCH, attempts: MAX_PITCH_ATTEMPTS - 1, created_at: recent() };

  it.each([
    ["a missing/refused key", () => new SttUnavailableError("Voice isn't available right now.", 401)],
    ["out of credit", () => new SttUnavailableError("ElevenLabs STT failed: 402 quota", 402)],
    ["a 503", () => new SttUnavailableError("ElevenLabs STT failed: 503", 503)],
    ["unreachable", () => new SttUnavailableError("ElevenLabs STT unreachable: fetch failed", null)],
  ])("%s on the final attempt defers it, gives the attempt back, and skips the salvage retry", async (_n, make) => {
    vi.mocked(transcribeSpeech).mockRejectedValueOnce(make());
    const before = Date.now();
    await processPitch(lastAttempt);
    expect(failedWith(/./)).toBe(false);
    expect(vi.mocked(transcribeSpeech)).toHaveBeenCalledTimes(1);
    const last = vi.mocked(setPitchStatus).mock.calls.at(-1)?.[0];
    expect(last?.status).toBe(lastAttempt.status);
    expect(last?.attempts).toBe(MAX_PITCH_ATTEMPTS - 1);
    expect((last?.runAfter?.getTime() ?? 0) - before).toBeGreaterThanOrEqual(OUTAGE_RETRY_MS - 1000);
  });

  it("past the outage grace the attempt is spent as before", async () => {
    vi.mocked(transcribeSpeech).mockRejectedValueOnce(new SttUnavailableError("ElevenLabs STT failed: 503", 503));
    await processPitch({ ...lastAttempt, created_at: new Date(Date.now() - OUTAGE_GRACE_MS - 60_000).toISOString() });
    expect(failedWith(/503/)).toBe(true);
  });

  it("a bad-audio 400 is still this pitch's failure, not an outage", async () => {
    vi.mocked(transcribeSpeech).mockRejectedValueOnce(new Error("ElevenLabs STT failed: 400 invalid_audio"));
    await processPitch(lastAttempt);
    expect(failedWith(/invalid_audio/)).toBe(true);
  });
});
