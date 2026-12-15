import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

/**
 * A SCREEN NEVER SHOWS THE BROWSER'S OWN WORDS (2026-12-15).
 *
 * 125 error lines across 78 screens showed `err instanceof Error ? err.message : …` as it came, so a dropped
 * connection read "Failed to fetch" and a failed load read "HTTP 500". They now go through errorText, which keeps a
 * server's sentence and turns the rest into one a person can act on. This keeps the next screen from showing raw text.
 */
const ALLOW = new Set([
  // Feeds explainAfterPitchError, which reads the raw text to choose a timeout message.
  "src/app/dashboard/sales-coach/[id]/after-pitch/page.tsx",
  // A diagnostics string sent to the server log, never shown.
  "src/components/care/CareChatWidget.tsx",
  // Test helper.
  "src/test/previousShape.tsx",
]);

function files(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === "__tests__" || name.startsWith(".")) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) files(p, out);
    else if (name.endsWith(".tsx")) out.push(p);
  }
  return out;
}

describe("a screen never shows the browser's own words", () => {
  it("every screen reads a caught error through errorText", () => {
    const offenders: string[] = [];
    for (const f of files(join(process.cwd(), "src"))) {
      const rel = relative(process.cwd(), f);
      if (ALLOW.has(rel)) continue;
      readFileSync(f, "utf8").split("\n").forEach((l, i) => {
        // `err.message` as it came, or spliced into a sentence ("Could not load growth — ${e.message}").
        if (/(\w+) instanceof Error \? \1\.message/.test(l) || /(— |: )\$\{(e|err|error)\.message\}/.test(l)) {
          offenders.push(`${rel}:${i + 1}`);
        }
      });
    }
    expect(offenders).toEqual([]);
  });
});
