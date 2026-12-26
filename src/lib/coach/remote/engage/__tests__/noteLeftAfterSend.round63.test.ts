import { describe, it, expect } from "vitest";
import { noteLeftAfterSend } from "../draftKeep";

/** Supervisor round 63: after a pause saved a note, the box keeps only what was added to it, never the part sent. */
describe("noteLeftAfterSend", () => {
  it("a box still holding just the sent note is emptied", () => {
    expect(noteLeftAfterSend("Out of office", "Out of office")).toBe("");
    expect(noteLeftAfterSend("  Out of office ", "Out of office")).toBe("");
  });
  it("words added after the sent note are kept alone", () => {
    expect(noteLeftAfterSend("Out of office. Back on the 4th", "Out of office")).toBe("Back on the 4th");
    expect(noteLeftAfterSend("Out of office, back Monday", "Out of office")).toBe("back Monday");
    expect(noteLeftAfterSend("Out of office\nCall Dana", "Out of office")).toBe("Call Dana");
  });
  it("a longer word that begins with the note is a change, kept whole", () => {
    expect(noteLeftAfterSend("Out of offices are shut", "Out of office")).toBe("Out of offices are shut");
  });
  it("a box changed some other way is kept as it is", () => {
    expect(noteLeftAfterSend("Out of the office", "Out of office")).toBe("Out of the office");
  });
  it("nothing sent leaves the box alone", () => {
    expect(noteLeftAfterSend("Typed", "")).toBe("Typed");
    expect(noteLeftAfterSend("", "")).toBe("");
  });
  it("with no note sent, the box is kept as typed, leading punctuation and all (mutation K5)", () => {
    expect(noteLeftAfterSend("- call back Monday", "")).toBe("- call back Monday");
  });
});
