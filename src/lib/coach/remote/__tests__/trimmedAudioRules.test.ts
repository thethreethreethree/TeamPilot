import { describe, it, expect } from "vitest";
import { MUTE_MARGIN_MS, silenceArgs, trimmedName, trimmedPath } from "../trimmedAudioRules";

/** The silenced copy (review 2026-12-13). Pinned: one name per set of trims, in the call's folder; every trim silenced with its margin. */
describe("trimmed audio rules", () => {
  it("names one copy per set of trims, order-free, in the call's own folder", () => {
    const a = [{ start_ms: 1000, end_ms: 2000 }, { start_ms: 5000, end_ms: 6000 }];
    expect(trimmedName(a)).toBe(trimmedName([...a].reverse()));
    expect(trimmedName(a)).not.toBe(trimmedName([a[0]!]));
    expect(trimmedName(a)).toMatch(/^[0-9a-f]{24}\.mp3$/);
    expect(trimmedPath("co", "s1", a)).toBe(`co/s1/trimmed/${trimmedName(a)}`);
  });
  it("silences every trim with the margin, never before zero, and refuses an empty set", () => {
    const args = silenceArgs("https://x/rec.webm", [{ start_ms: 100, end_ms: 2000 }, { start_ms: 5000, end_ms: 6500 }]);
    expect(args).toContain("https://x/rec.webm");
    expect(args[args.indexOf("-af") + 1]).toBe(`volume=enable='between(t,0.000,${((2000 + MUTE_MARGIN_MS) / 1000).toFixed(3)})+between(t,4.700,6.800)':volume=0`);
    expect(args.at(-1)).toBe("pipe:1");
    expect(() => silenceArgs("u", [])).toThrow();
  });
});
