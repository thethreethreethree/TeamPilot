import { describe, it, expect } from "vitest";
import { hashShareToken, newShareToken, shareAudio, sharedLines, TOKEN_RE } from "../shareLinks";

/** Share links (0399; F9.11). Pinned: a trimmed line never shows; a clip is by time and drops untimed lines; audio only for a whole, untrimmed call; only the token's hash identifies it. */
const line = (seq: number, atMs: number | null) => ({ seq, speaker: "customer", text: `l${seq}`, atMs });
describe("share links", () => {
  it("a trimmed line never shows; a clip keeps only its timed lines", () => {
    const lines = [line(1, 0), line(2, 30_000), line(3, 60_000), line(4, null)];
    const trims = [{ start_ms: 25_000, end_ms: 35_000 }];
    expect(sharedLines(lines, trims, null).map((l) => l.seq)).toEqual([1, 3, 4]);
    expect(sharedLines(lines, [], { startMs: 20_000, endMs: 70_000 }).map((l) => l.seq)).toEqual([2, 3]);
    expect(sharedLines(lines, trims, { startMs: 20_000, endMs: 70_000 }).map((l) => l.seq)).toEqual([3]);
  });
  it("audio only for a whole call with no active trims", () => {
    expect(shareAudio(null, [])).toBe(true);
    expect(shareAudio({ startMs: 0, endMs: 1 }, [])).toBe(false);
    expect(shareAudio(null, [{ start_ms: 0, end_ms: 1 }])).toBe(false);
  });
  it("a token is random, the right shape, and only its hash is kept", () => {
    const a = newShareToken();
    const b = newShareToken();
    expect(a.token).not.toBe(b.token);
    expect(a.token).toMatch(TOKEN_RE);
    expect(a.hash).toBe(hashShareToken(a.token));
    expect(a.hash).toMatch(/^[0-9a-f]{64}$/);
  });
});
