import { describe, it, expect } from "vitest";
import { parseThemes, themePrompt, MAX_THEMES, type CallLines } from "../themeSpotter";

/** Theme Spotter's reader (0424, F14.1): only lines that were shown may be cited; a theme with no evidence isn't kept. */
const CALLS: CallLines[] = [
  { ref: 1, lines: [{ seq: 4, text: "it is just too expensive for us right now" }, { seq: 9, text: "we already pay less elsewhere" }] },
  { ref: 2, lines: [{ seq: 2, text: "I need to talk it over with my wife first" }] },
];
const ans = (themes: unknown) => JSON.stringify({ themes });

describe("parseThemes", () => {
  it("keeps a theme with its cited lines and sub-themes", () => {
    const t = parseThemes(ans([{ title: "Price", summary: "Customers find it costly.", quotes: [{ call: 1, seq: 4 }], subthemes: [{ title: "Cheaper elsewhere", quotes: [{ call: 1, seq: 9 }] }] }]), CALLS)!;
    expect(t).toEqual([{ title: "Price", summary: "Customers find it costly.", quotes: [{ call: 1, seq: 4 }], subthemes: [{ title: "Cheaper elsewhere", quotes: [{ call: 1, seq: 9 }] }], calls: [1] }]);
  });
  it("C-CS-03: keeps every call the theme came up on that was in the excerpt, once, plus the quoted calls", () => {
    const t = parseThemes(ans([{ title: "Price", summary: "s", calls: [2, 2, 99, "1", 1.5], quotes: [{ call: 1, seq: 4 }] }]), CALLS)!;
    expect(t[0]!.calls).toEqual([1, 2]);
  });
  it("drops a cited line that wasn't shown, a repeat, and a theme left with no evidence", () => {
    const t = parseThemes(
      ans([
        { title: "Price", summary: "s", quotes: [{ call: 1, seq: 4 }, { call: 1, seq: 4 }, { call: 1, seq: 99 }, { call: 7, seq: 4 }] },
        { title: "Made up", summary: "s", quotes: [{ call: 3, seq: 1 }] },
      ]),
      CALLS,
    )!;
    expect(t).toHaveLength(1);
    expect(t[0]!.quotes).toEqual([{ call: 1, seq: 4 }]);
  });
  it("an unreadable answer is null (recorded as unusable), never 'no themes'", () => {
    expect(parseThemes("not json", CALLS)).toBeNull();
    expect(parseThemes(JSON.stringify({ nope: [] }), CALLS)).toBeNull();
    expect(parseThemes(ans([]), CALLS)).toEqual([]);
  });
  it(`keeps at most ${MAX_THEMES} themes`, () => {
    const many = Array.from({ length: MAX_THEMES + 3 }, (_, i) => ({ title: `T${i}`, summary: "s", quotes: [{ call: 2, seq: 2 }] }));
    expect(parseThemes(ans(many), CALLS)).toHaveLength(MAX_THEMES);
  });
});

describe("themePrompt", () => {
  it("numbers each call and line so the answer can cite them", () => {
    const p = themePrompt("  Why do they hesitate? ", CALLS);
    expect(p.startsWith("QUESTION: Why do they hesitate?")).toBe(true);
    expect(p).toContain("CALL 1\n4: it is just too expensive for us right now");
    expect(p).toContain("CALL 2\n2: I need to talk it over with my wife first");
  });
});

import { themeTrackerDraft } from "../themeSpotter";
import { cleanExamples } from "../smartTrackers";

/** F14.4: a theme becomes a smart tracker's starting name and examples — its own words, never a customer's line. */
describe("themeTrackerDraft", () => {
  it("uses the title as the name and the summary's sentences plus sub-theme titles as examples", () => {
    const d = themeTrackerDraft({ title: "Price feels too high", summary: "Customers say the monthly cost is too much. Some compare it with cheaper offers.", subthemes: [{ title: "Cheaper elsewhere" }, { title: "Tax" }] });
    expect(d.name).toBe("Price feels too high");
    expect(d.examples).toEqual(["Customers say the monthly cost is too much.", "Some compare it with cheaper offers.", "Cheaper elsewhere"]);
    expect(cleanExamples(d.examples)).toEqual(d.examples); // the route accepts them as they are
  });
  it("keeps the name to 60 characters and every example to 200, dropping repeats", () => {
    const long = "word ".repeat(80).trim() + ".";
    const d = themeTrackerDraft({ title: "T".repeat(90), summary: long, subthemes: [{ title: long }] });
    expect(d.name).toHaveLength(60);
    expect(d.examples).toHaveLength(1);
    expect(d.examples[0]!.length).toBeLessThanOrEqual(200);
  });
  it("returns no examples when nothing is long enough, so the screen asks the manager to write one", () => {
    expect(themeTrackerDraft({ title: "Fee", summary: "Fee.", subthemes: [] }).examples).toEqual([]);
  });
});
