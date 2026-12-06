import { describe, it, expect } from "vitest";
import { matchSpeaker } from "../speakerMatch";

/** E33 (Gong F8.3): a named customer speaker matches one account contact by full name, or a unique first name. */
const cs = [
  { id: "c1", name: "Dana Lee" },
  { id: "c2", name: "José Ruiz" },
  { id: "c3", name: "Sam Ortiz" },
  { id: "c4", name: "Sam Patel" },
  { id: "c5", name: null },
];
describe("matchSpeaker", () => {
  it("allowed: full name ignoring case, accents, punctuation and spaces", () => {
    expect(matchSpeaker("  dana   LEE ", cs)?.id).toBe("c1");
    expect(matchSpeaker("Jose Ruiz", cs)?.id).toBe("c2");
    expect(matchSpeaker("Dana Lee.", cs)?.id).toBe("c1");
  });
  it("allowed: an apostrophe joins a name (straight or curly), a hyphen separates", () => {
    const irish = [{ id: "o1", name: "Sean OBrien" }, { id: "o2", name: "Ann Lee-Smith" }];
    expect(matchSpeaker("Sean O'Brien", irish)?.id).toBe("o1");
    expect(matchSpeaker("sean o’brien", irish)?.id).toBe("o1");
    expect(matchSpeaker("Ann Lee Smith", irish)?.id).toBe("o2");
  });
  it("allowed: a single word that is exactly one contact's first name", () => {
    expect(matchSpeaker("Dana", cs)?.id).toBe("c1");
  });
  it("refused: ambiguous first name, an unknown full name, a blank name, a partial last name", () => {
    expect(matchSpeaker("Sam", cs)).toBeNull();
    expect(matchSpeaker("Dana Smith", cs)).toBeNull();
    expect(matchSpeaker("", cs)).toBeNull();
    expect(matchSpeaker(null, cs)).toBeNull();
    expect(matchSpeaker("Lee", cs)).toBeNull();
  });
  it("refused: two contacts with the same full name", () => {
    expect(matchSpeaker("Dana Lee", [...cs, { id: "c9", name: "dana lee" }])).toBeNull();
  });
});
