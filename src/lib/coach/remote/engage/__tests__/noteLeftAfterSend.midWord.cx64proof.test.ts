import { describe, it, expect } from "vitest";
import { noteLeftAfterSend } from "../draftKeep";

/**
 * cx64 F6: noteLeftAfterSend treats ".", ",", "-" (and the rest of its class) right after the sent note as a word's end, so
 * a note whose last word or number was carried on after Send is split inside it: the rep's "5.50 per seat" keeps
 * "50 per seat", "1,000" keeps "000", "follow-up" keeps "up call". The helper's own rule ("Out of office" then
 * "s are shut" is a different word, so the box stays as it is) should cover these too: the box was changed, not added to.
 */
describe("cx64 F6: words carried on past the sent note", () => {
  it("a number carried on after Send is not split at its decimal point", () => {
    expect(noteLeftAfterSend("Price is 5.50 per seat", "Price is 5")).toBe("Price is 5.50 per seat");
  });
  it("a number carried on after Send is not split at its thousands comma", () => {
    expect(noteLeftAfterSend("Budget 1,000 confirmed", "Budget 1")).toBe("Budget 1,000 confirmed");
  });
  it("a hyphenated word carried on after Send is not split at its hyphen", () => {
    expect(noteLeftAfterSend("Book a follow-up call", "Book a follow")).toBe("Book a follow-up call");
  });
  it("only a full stop typed after Send, at the box's end, leaves nothing added (review round 64)", () => {
    expect(noteLeftAfterSend("Price is 5.", "Price is 5")).toBe("");
  });
  it("a full stop then new words keeps just the new words (review round 64)", () => {
    expect(noteLeftAfterSend("Price is 5. Call Friday", "Price is 5")).toBe("Call Friday");
  });
});
