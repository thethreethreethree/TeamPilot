import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

/**
 * cx61 proof: round 60 moved the OUTER overlay of three side sheets to end above the update notice
 * (bottom-[var(--update-banner-h,0px)]), but each sheet's panel is still h-dvh, a full viewport tall. A flex child with an
 * explicit height is not shrunk to its row's height, so the panel runs banner-height past the overlay's bottom and its
 * last row (the composer / Send / form footer) sits under the z-[80] update notice. Measured in headless Chrome on a
 * model of the same CSS: the bottom button's hit-test returned the banner; with h-full it returned the button.
 * The C.A.R.E mobile drawer (fixed inset-y-0 h-dvh) is anchored to the viewport, not to the shell that now ends above
 * the notice, so its "Back to ELOSTATE" footer is under the notice too.
 */
const panelLine = (file: string, marker: RegExp) => {
  const lines = readFileSync(file, "utf8").split("\n");
  const i = lines.findIndex((l) => marker.test(l));
  expect(i, `${file}: marker`).toBeGreaterThan(-1);
  return lines[i]!;
};

describe("side sheets inside an overlay that ends above the update notice (cx61 proof)", () => {
  it.each([
    ["src/components/learning/AskJeffPanel.tsx", /className="w-full max-w-md bg-base border-l border-ember-400\/30/],
    ["src/components/feedback/FeedbackPanel.tsx", /className="w-full max-w-md bg-base border-l border-default shadow-2xl/],
    ["src/components/care/ConversationsApp.tsx", /className="w-full max-w-md bg-base border-l border-default (h-dvh|h-full) flex/],
  ])("%s: the panel is not a full viewport tall", (file, marker) => {
    const src = readFileSync(file, "utf8");
    expect(src).toContain("bottom-[var(--update-banner-h,0px)]");
    expect(panelLine(file, marker)).not.toMatch(/\bh-dvh\b/);
  });

  it("the C.A.R.E mobile drawer ends above the update notice", () => {
    const line = panelLine("src/components/care/CareShell.tsx", /<aside className="w-56 flex-shrink-0 bg-brand-shell/);
    expect(line).toMatch(/update-banner-h/);
  });

  it("the three phone C.A.R.E bottom sheets end above the update notice (supervisor round 61)", () => {
    const src = readFileSync("src/components/care/mobile/CareRadialHome.tsx", "utf8");
    expect(src).not.toContain("fixed inset-0 z-[70]");
    expect(src.split("fixed inset-x-0 top-0 bottom-[var(--update-banner-h,0px)] z-[70] bg-black/60 flex items-end").length - 1).toBe(3);
  });
  it("each phone sheet's panel scrolls within the shortened overlay (cross-exam round 62)", () => {
    const src = readFileSync("src/components/care/mobile/CareRadialHome.tsx", "utf8");
    const panels = src.split("bg-black/60 flex items-end").slice(1).map((rest) => /className="([^"]*rounded-t-2xl[^"]*)"/.exec(rest)?.[1] ?? "");
    expect(panels).toHaveLength(3);
    for (const c of panels) {
      expect(c).toMatch(/max-h-/);
      expect(c).toMatch(/overflow-y-auto/);
    }
  });
  it("the C.A.R.E drawer's offsets are undone where it sits in the row (md and up)", () => {
    const line = panelLine("src/components/care/CareShell.tsx", /<aside className="w-56 flex-shrink-0 bg-brand-shell/);
    expect(line).toMatch(/md:top-auto md:bottom-auto/);
    expect(line).not.toMatch(/\bh-dvh\b/);
  });
});
