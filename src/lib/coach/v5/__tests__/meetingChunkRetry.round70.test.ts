import { describe, it, expect, vi, afterEach } from "vitest";
import { postMeetingAudioChunk } from "../useMeetingCoaching";

/**
 * Cross-exam round 70: a meeting's audio piece is sent until it lands, with the same growing waits as a sales call's
 * pieces (supervisor round 69 replaced one retry 1.5 s later). A refusal that won't change is not retried.
 */
afterEach(() => vi.unstubAllGlobals());
const noWait = async () => undefined;

describe("review round 70: meeting audio pieces", () => {
  it("a piece refused 4 times by a busy or failing server lands on the 5th try", async () => {
    const statuses = [503, 503, 429, 500, 200];
    const f = vi.fn(async (_u: string, _i?: RequestInit) => new Response("{}", { status: statuses.shift() ?? 200 }));
    vi.stubGlobal("fetch", f);
    await expect(postMeetingAudioChunk("m1", 3, new Blob(["x"], { type: "audio/webm" }), noWait)).resolves.toBe(true);
    expect(f).toHaveBeenCalledTimes(5);
    expect(String(f.mock.calls[0]![0])).toBe("/api/coach/sales-session/m1/audio-chunk?seq=3");
  });
  it("a refusal that won't change (400) is tried once and reported as not landed", async () => {
    const f = vi.fn(async () => new Response("{}", { status: 400 }));
    vi.stubGlobal("fetch", f);
    await expect(postMeetingAudioChunk("m1", 3, new Blob(["x"]), noWait)).resolves.toBe(false);
    expect(f).toHaveBeenCalledTimes(1);
  });
});
