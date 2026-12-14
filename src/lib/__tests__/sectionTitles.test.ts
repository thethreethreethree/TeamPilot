import { describe, it, expect } from "vitest";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

/**
 * EVERY SECTION NAMES ITS BROWSER TAB (2026-12-15).
 *
 * Every Remote Sales, C.A.R.E and Schedule tab read "ELOSTATE", so a rep with Pipeline, a call and the Library open
 * could not tell the tabs apart, and a screen reader announced the same name on every page change. Each module layout
 * now sets a template ("%s · Remote Sales · ELOSTATE") and each section folder a layout naming itself. A section
 * added without one would fall back to the bare module name; this test catches it.
 */
const MODULES = ["remote-sales", "care", "schedule"];
const root = join(process.cwd(), "src/app/dashboard");

describe("every module section names its tab", () => {
  for (const m of MODULES) {
    it(`${m}: the module layout sets a title template`, () => {
      const s = readFileSync(join(root, m, "layout.tsx"), "utf8");
      expect(s).toMatch(/export const metadata[\s\S]*template: "%s · [^"]+ · ELOSTATE"/);
    });

    it(`${m}: every section folder has a layout with a title`, () => {
      const missing: string[] = [];
      for (const d of readdirSync(join(root, m))) {
        const dir = join(root, m, d);
        if (d.startsWith("_") || !statSync(dir).isDirectory()) continue;
        const layout = join(dir, "layout.tsx");
        if (!existsSync(layout) || !/title: "[^"]+"/.test(readFileSync(layout, "utf8"))) missing.push(`${m}/${d}`);
      }
      expect(missing).toEqual([]);
    });
  }

  it("the sign-in page names its tab", () => {
    expect(readFileSync(join(process.cwd(), "src/app/login/layout.tsx"), "utf8")).toMatch(/title: "Sign in"/);
  });
});
