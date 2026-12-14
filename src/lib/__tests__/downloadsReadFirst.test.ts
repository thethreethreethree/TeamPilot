import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

/**
 * A DOWNLOAD READS THE ANSWER BEFORE SAVING IT (review 2026-12-15).
 *
 * A link (or a script) pointed straight at an API route navigates the tab there: when the route refuses, the person
 * leaves the app for a raw `{"error": ...}` page. Screens fetch the file with `downloadFile` (src/lib/http), which turns
 * a refusal into the route's own sentence on the page.
 */
function files(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === "__tests__" || name.startsWith(".")) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) files(p, out);
    else if (name.endsWith(".tsx")) out.push(p);
  }
  return out;
}

describe("downloads read the answer first", () => {
  it("no screen links or navigates straight to an API route", () => {
    const offenders: string[] = [];
    for (const f of files(join(process.cwd(), "src"))) {
      const code = readFileSync(f, "utf8");
      if (/href=\{?[`"']\/api\/|\.href = [`"']\/api\/|window\.location(\.href)? = [`"']\/api\/|window\.open\([`"']\/api\//.test(code)) offenders.push(relative(process.cwd(), f));
    }
    expect(offenders).toEqual([]);
  });
});
