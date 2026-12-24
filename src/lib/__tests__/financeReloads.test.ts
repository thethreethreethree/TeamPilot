import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, existsSync } from "node:fs";
import { join } from "node:path";

/**
 * A FINANCE PAGE'S REFRESH FAILS LOUD (review 2026-12-15).
 *
 * Each finance page's first load sends a failure to "Couldn't load" (`load().catch(() => setLoadFailed(true))`). The
 * refresh after an action called a bare `load()`: when it failed the rejection went nowhere and the page kept showing
 * the list from before the action, as if it were current. A page whose load can throw refreshes the same way it loads.
 */
describe("finance refreshes after an action", () => {
  it("no page that sends a failed load to Couldn't load refreshes with a bare load()", () => {
    const root = join(process.cwd(), "src/app/dashboard/finance");
    const offenders: string[] = [];
    let pages = 0;
    for (const d of readdirSync(root)) {
      const f = join(root, d, "page.tsx");
      if (!existsSync(f)) continue;
      const code = readFileSync(f, "utf8");
      // useLoadFailure (2026-12-24) is the same first-load handler: `load().catch(loadFailure)`.
      if (!/load\(\)\.catch\((?:\(\) => setLoadFailed\(true\)|loadFailure)\)/.test(code)) continue;
      pages++;
      code.split("\n").forEach((l, i) => {
        if (/^\s+(await |void )?load\(\);\s*$/.test(l)) offenders.push(`${d}/page.tsx:${i + 1}`);
      });
    }
    expect(pages).toBeGreaterThan(5);
    expect(offenders).toEqual([]);
  });
});
