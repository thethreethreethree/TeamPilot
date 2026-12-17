import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { CONTROL_WINDOW_SCOPE } from "../controlWindowCopy";

/** The control-window sentence names what keeps working; it must agree with which calls are controlExempt (§2.2 drift guard). */
const src = readFileSync(resolve(__dirname, "../../claude.ts"), "utf8");
function exempt(fn: string): boolean {
  const start = src.indexOf(`export async function ${fn}(`);
  if (start < 0) throw new Error(`${fn} not found in claude.ts`);
  const next = src.indexOf("export async function", start + 10);
  return src.slice(start, next < 0 ? undefined : next).includes("controlExempt: true");
}

describe("control window copy matches the exempt/gated split", () => {
  it.each(["liveSalesCue", "liveMeetingCue", "callBriefCoach", "dealBriefCoach", "smartTrackerCoach", "askCoachTurn"])(
    "%s keeps working in the window (the copy says so)",
    (fn) => expect(exempt(fn)).toBe(true),
  );
  it.each(["generateCareReply", "flowDraftCoach", "emailRephraseCoach"])("%s waits for the window (chat / drafting)", (fn) =>
    expect(exempt(fn)).toBe(false),
  );
  it("the sentence names both halves", () => {
    expect(CONTROL_WINDOW_SCOPE).toMatch(/live cues/);
    expect(CONTROL_WINDOW_SCOPE).toMatch(/drafts messages/);
  });
});
