import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";

/**
 * Review round 53: a row of buttons drawn as one bordered group ("inline-flex overflow-hidden") clipped the buttons that
 * did not fit, and the dashboard can't scroll sideways, so on a phone or tablet the last choices could not be pressed
 * (Engage's "When it runs" lost five of twelve at 390px). Every such group wraps instead (flex-wrap): one that fits
 * looks the same, one that doesn't goes onto a second line. Pinned for every component, so a new group can't clip.
 */
const SRC = join(__dirname, "..");

function tsxFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (name === "__tests__") continue;
    if (statSync(p).isDirectory()) tsxFiles(p, out);
    else if (name.endsWith(".tsx")) out.push(p);
  }
  return out;
}

describe("button groups wrap rather than clip", () => {
  it("no component draws a clipped group that cannot wrap", () => {
    const clipped = tsxFiles(SRC).flatMap((p) =>
      readFileSync(p, "utf8").split("\n").flatMap((l, i) => (/\binline-flex overflow-hidden\b/.test(l) ? [`${relative(SRC, p)}:${i + 1}`] : [])),
    );
    expect(clipped).toEqual([]);
  });
  it("the check reads real components (it is not passing on an empty folder)", () => {
    const files = tsxFiles(SRC);
    expect(files.length).toBeGreaterThan(100);
    expect(files.some((p) => readFileSync(p, "utf8").includes("inline-flex flex-wrap overflow-hidden"))).toBe(true);
  });
});
