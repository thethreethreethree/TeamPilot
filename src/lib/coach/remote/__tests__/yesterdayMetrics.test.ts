import { describe, it, expect } from "vitest";
import { meetingFocus, nextBookedCall, skillScores } from "../yesterdayMetrics";
import { REMOTE_RUBRIC_VERSION } from "@/lib/coach/pitchScore/rubricRemote";

/**
 * Yesterday's Metrics (founder edits 2026-11-30, E6): each skill out of 100 is the element's points over its rubric
 * maximum, averaged; "doesn't apply" left out; no data → no number (never 0). The next booked call and its focus.
 */
describe("five skills out of 100", () => {
  const pitches = [{ id: "p1", rubric_version: REMOTE_RUBRIC_VERSION }, { id: "p2", rubric_version: REMOTE_RUBRIC_VERSION }];
  it("points over the rubric's maximum, averaged over yesterday's calls", () => {
    const r = skillScores(pitches, [
      { pitch_id: "p1", element_id: "deliv.objectionHandling", grade: "hit", points: 8 }, // 8/8
      { pitch_id: "p2", element_id: "deliv.objectionHandling", grade: "partial", points: 4 }, // 4/8
      { pitch_id: "p1", element_id: "deliv.pace", grade: "missed", points: 0 }, // 0/4
      { pitch_id: "p2", element_id: "deliv.tone", grade: "na", points: 0 }, // doesn't apply → left out
    ]);
    const by = Object.fromEntries(r.skills.map((k) => [k.key, k.score]));
    expect(r.scored).toBe(2);
    expect(by).toEqual({ talkListen: null, pace: 0, tone: null, questions: null, objections: 75 });
    expect(r.skills.map((k) => k.label)).toEqual(["Talk / listen", "Rate of speech", "Tone", "Questions", "Objection handling"]);
  });
  it("an element of a pitch not in yesterday's list is ignored; points are clamped to the maximum", () => {
    const r = skillScores([{ id: "p1", rubric_version: REMOTE_RUBRIC_VERSION }], [
      { pitch_id: "other", element_id: "deliv.pace", grade: "hit", points: 4 },
      { pitch_id: "p1", element_id: "deliv.pace", grade: "hit", points: 99 },
    ]);
    expect(r.skills.find((k) => k.key === "pace")?.score).toBe(100);
  });
});

describe("next meeting's focus", () => {
  it("the soonest booked call on an open deal, today or later", () => {
    const n = nextBookedCall(
      [
        { id: "a", status: "open", nextCallDate: "2026-11-29" }, // past
        { id: "b", status: "won", nextCallDate: "2026-12-01" }, // closed
        { id: "c", status: "open", nextCallDate: "2026-12-03" },
        { id: "d", status: "open", nextCallDate: "2026-12-02" },
        { id: "e", status: "open", nextCallDate: null },
      ],
      "2026-11-30",
    );
    expect(n?.id).toBe("d");
  });
  it("the brief's agenda and bring-up, up to three each; anything malformed is dropped", () => {
    expect(meetingFocus({ agenda: [{ text: "Confirm install date" }, { text: " " }, 3], bring_up: [{ text: "Price in writing", seq: 4 }] })).toEqual({ agenda: ["Confirm install date"], bringUp: ["Price in writing"] });
    expect(meetingFocus(null)).toEqual({ agenda: [], bringUp: [] });
  });
});
