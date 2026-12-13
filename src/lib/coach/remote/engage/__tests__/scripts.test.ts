import { describe, it, expect } from "vitest";
import { personaFits, personaWords, scriptsForCall } from "../scripts";

/** Call scripts by persona (0475; C-ENG-53): a script fits when every word of its persona is in the contact's title. */
describe("persona matching", () => {
  it("words ignore case, punctuation and joining words", () => {
    expect(personaWords("VP of Operations, North & South")).toEqual(["vp", "operations", "north", "south"]);
    expect(personaWords(null)).toEqual([]);
  });
  it("fits when every persona word is in the title", () => {
    expect(personaFits("VP Operations", "VP of Operations, North")).toBe(true);
    expect(personaFits("vp operations", "VP, OPERATIONS")).toBe(true);
    expect(personaFits("Office manager", "Office manager")).toBe(true);
  });
  it("doesn't fit on part of the persona, part of a word, no title, or no persona", () => {
    expect(personaFits("VP Operations", "VP Sales")).toBe(false);
    expect(personaFits("Ops", "Operations lead")).toBe(false);
    expect(personaFits("VP Operations", null)).toBe(false);
    expect(personaFits(null, "VP Operations")).toBe(false);
    expect(personaFits("  ", "VP Operations")).toBe(false);
  });
  it("splits the scripts: theirs first, the rest after, each in the order given", () => {
    const s = [
      { id: "a", name: "Anyone opener", persona: null },
      { id: "b", name: "Ops discovery", persona: "Operations" },
      { id: "c", name: "Finance", persona: "CFO" },
      { id: "d", name: "Ops pricing", persona: "VP Operations" },
    ];
    const r = scriptsForCall(s, "VP Operations");
    expect(r.forThem.map((x) => x.id)).toEqual(["b", "d"]);
    expect(r.others.map((x) => x.id)).toEqual(["a", "c"]);
    expect(scriptsForCall(s, null).forThem).toEqual([]);
  });
});
