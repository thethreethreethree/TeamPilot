import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Review 2026-12-15: an uploaded recording's words are saved as `unknown` lines in ONE atomic write (a new version),
 * never a line-by-line append that could collide with an earlier upload's lines or leave holes.
 */
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/coach/remote/vocabulary", () => ({ readCompanyKeyterms: vi.fn() }));
vi.mock("@/lib/care/voice/elevenlabs", () => ({ transcribeWithDiarization: vi.fn() }));
vi.mock("@/lib/coach/remote/session/failures", () => ({ recordSessionFailure: vi.fn() }));
const replace = vi.hoisted(() => vi.fn());
const append = vi.hoisted(() => vi.fn());
vi.mock("@/lib/data/salesCoach", () => ({ replaceSessionTranscript: replace, appendTranscriptSegment: append }));
import { saveUnattributedTranscript } from "../transcribeUpload";

beforeEach(() => {
  replace.mockReset().mockResolvedValue({ ok: true, count: 2 });
  append.mockReset();
});

describe("saveUnattributedTranscript", () => {
  it("writes every line in one replace, as unknown, keeping each voice id and the timing", async () => {
    await saveUnattributedTranscript("s1", "2026-12-01T10:00:00.000Z", [
      { speakerId: "v1", text: "Hello there.", start: 0, end: 1.5 },
      { speakerId: "v2", text: "Hi.", start: 2 },
    ]);
    expect(append).not.toHaveBeenCalled();
    expect(replace).toHaveBeenCalledTimes(1);
    const [sid, segs] = replace.mock.calls[0]!;
    expect(sid).toBe("s1");
    expect(segs).toEqual([
      { speaker: "unknown", text: "Hello there.", seq: 0, spokenAt: "2026-12-01T10:00:00.000Z", endedAt: "2026-12-01T10:00:01.500Z", speakerId: "v1" },
      { speaker: "unknown", text: "Hi.", seq: 1, spokenAt: "2026-12-01T10:00:02.000Z", endedAt: null, speakerId: "v2" },
    ]);
  });
  it("a failed save never fails the upload", async () => {
    replace.mockResolvedValueOnce({ ok: false, count: 0 });
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(saveUnattributedTranscript("s1", null, [{ speakerId: "v1", text: "x" }])).resolves.toBeUndefined();
    expect(err).toHaveBeenCalled();
  });
  it("nothing to save is no write", async () => {
    await saveUnattributedTranscript("s1", null, []);
    expect(replace).not.toHaveBeenCalled();
  });
});
