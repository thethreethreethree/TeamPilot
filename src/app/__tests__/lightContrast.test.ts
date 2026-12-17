import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { execSync } from "node:child_process";
import { resolve } from "node:path";

/**
 * Light mode remaps pale status text (globals.css, review 2026-12-17). Every remapped colour must reach WCAG AA (4.5:1)
 * on the light surfaces, and every pale status class the code uses must be covered, so a new hue can't slip in pale.
 */
const css = readFileSync(resolve(__dirname, "../globals.css"), "utf8");
const lum = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};
const contrast = (a: string, b: string) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x! + 0.05) / (y! + 0.05);
};
const map = new Map<string, string>();
for (const m of css.matchAll(/((?:\[data-theme="light"\] \.text-[a-z]+-\d00(?:, )?)+) \{ color: (#[0-9a-f]{6}); \}/g)) {
  for (const c of m[1]!.matchAll(/\.text-([a-z]+-\d00)/g)) map.set(c[1]!, m[2]!);
}

describe("light mode status text contrast", () => {
  it("the remap block is present", () => expect(map.size).toBeGreaterThanOrEqual(27));

  it.each([["white", "#ffffff"], ["page base", "#fafafa"], ["raised surface", "#f4f4f5"]])("every remapped colour passes AA on %s", (_n, bg) => {
    for (const [cls, col] of map) expect(contrast(col, bg), `${cls} ${col} on ${bg}`).toBeGreaterThanOrEqual(4.5);
  });

  it("every pale status class used in the app is remapped", () => {
    const out = execSync(`git grep -hoE "(^|[\\" ])text-(yellow|emerald|amber|red|green|rose|sky|blue|orange)-(200|300|400)[\\" ]" -- "src/**/*.tsx"`, { encoding: "utf8" });
    const used = new Set([...out.matchAll(/text-([a-z]+-\d00)/g)].map((m) => m[1]!));
    const missing = [...used].filter((c) => !map.has(c));
    expect(missing).toEqual([]);
  });
});
