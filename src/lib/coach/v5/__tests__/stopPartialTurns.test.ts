import { describe, it, expect } from "vitest";
import { stopPartialTurns } from "../callAudio";

/** Pre-Zoom review 2026-12-01: the sentence in progress at Stop was dropped. */
describe("stopPartialTurns", () => {
  const now = Date.parse("2026-12-01T10:00:00Z");
  it("phone/video: each side's words in progress become a final line, the rep first", () => {
    expect(stopPartialTurns({ repOnlyMic: true, repPartial: " so shall we book it ", prospectPartial: "yes let's do", now })).toEqual([
      { text: "so shall we book it", speaker: "agent", pending: false, source: "video-mic", spokenAt: "2026-12-01T10:00:00.000Z" },
      { text: "yes let's do", speaker: "customer", pending: false, source: "call-audio", spokenAt: "2026-12-01T10:00:00.000Z" },
    ]);
  });
  it("blank partials add nothing", () => {
    expect(stopPartialTurns({ repOnlyMic: true, repPartial: "  ", prospectPartial: "", now })).toEqual([]);
  });
  it("in person (one mic, both voices): nothing is added — the speaker isn't known", () => {
    expect(stopPartialTurns({ repOnlyMic: false, repPartial: "hello", prospectPartial: "", now })).toEqual([]);
  });
});
