import { describe, it, expect } from "vitest";
import { switchedUnsentLine } from "../sendReadBack";

// Supervisor round 33 (cross-exam D3): after Start new, held words had no line saying how to send them.
describe("switchedUnsentLine", () => {
  it("says how to send the words in the new conversation", () => {
    // Supervisor round 34: they are not held there, so the line says to send them, not to change them.
    expect(switchedUnsentLine(null)).toMatch(/send it here if it did not arrive\.$/);
  });
});
