import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { micIsRepOnly } from "@/lib/coach/sessionContext";

/**
 * Speakerphone calls (review 2026-12-17). A phone or video call's mic hears the rep alone, so the live hook forces every
 * mic line to the rep. A cellphone call on speaker next to the computer breaks that: the mic hears the prospect too,
 * and forcing their words to the rep would keep them mislabeled for good (the live transcript is canonical). The hook
 * asks micIsRepOnly at both places it used to ask the context alone.
 */
describe("micIsRepOnly", () => {
  it("a phone or video call through an earpiece or a shared tab: the mic is the rep's", () => {
    expect(micIsRepOnly("phone", false)).toBe(true);
    expect(micIsRepOnly("video", false)).toBe(true);
  });
  it("the same call on speaker next to the computer: the mic hears both", () => {
    expect(micIsRepOnly("phone", true)).toBe(false);
    expect(micIsRepOnly("video", true)).toBe(false);
  });
  it("in person the mic always hears both", () => {
    expect(micIsRepOnly("in_person", false)).toBe(false);
    expect(micIsRepOnly(null, false)).toBe(false);
  });
  it("the live hook decides the rep-only mic through it, at the live split and at Stop", () => {
    const src = readFileSync(join(process.cwd(), "src/lib/coach/v5/useLiveCoaching.ts"), "utf8");
    expect(src.match(/micIsRepOnly\(contextRef\.current, micHearsBothRef\.current\)/g)?.length).toBe(2);
    expect(src).not.toMatch(/micHearsRepOnly\(contextRef/);
  });
});
