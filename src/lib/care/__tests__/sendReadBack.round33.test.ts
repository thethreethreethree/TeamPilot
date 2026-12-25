import { describe, it, expect } from "vitest";
import { switchedUnsentLine } from "../sendReadBack";

// Supervisor round 33 (cross-exam D3): after Start new, held words had no line saying how to send them.
describe("switchedUnsentLine", () => {
  it("says how to send the words in the new conversation", () => {
    // Supervisor round 34: they are not held there, so the line says to send them, not to change them. Cross-exam round
    // 39: it names the button the widget shows ("Send here anyway") and never asks to check a conversation off screen.
    expect(switchedUnsentLine(null)).toMatch(/press Send here anyway to send it in this conversation too\.$/);
    expect(switchedUnsentLine(null)).not.toMatch(/if it did not arrive|check/i);
    expect(switchedUnsentLine(false)).toMatch(/wasn't sent/);
  });
});
