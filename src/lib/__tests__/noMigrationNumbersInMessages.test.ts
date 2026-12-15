import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

/**
 * Audit 2026-12-15: 59 messages a client could see said a feature was "waiting on database migration 0284" or
 * "(migration 0201 pending)": an internal record number the client can do nothing with. They now say the feature
 * isn't available on the account yet. Pinned: no string literal under src/app/api or src/components names a
 * migration by number. Comments and server logs may.
 */
function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (name === "__tests__") continue;
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.tsx?$/.test(name)) out.push(p);
  }
  return out;
}

describe("client messages carry no migration numbers", () => {
  it("no string literal in routes or components names a migration", () => {
    const hits: string[] = [];
    for (const f of [...walk("src/app/api"), ...walk("src/components"), ...walk("src/app/dashboard")]) {
      const src = readFileSync(f, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
      src.split("\n").forEach((line, i) => {
        const code = line.replace(/(^|\s)\/\/.*$/, "");
        if (/console\.(log|warn|error|info)/.test(code)) return;
        for (const m of code.matchAll(/"([^"]*)"|`([^`]*)`|'([^']*)'/g)) {
          const text = m[1] ?? m[2] ?? m[3] ?? "";
          if (/migration \d{3,4}|\b0\d{3} pending/.test(text)) hits.push(`${f}:${i + 1}`);
        }
      });
    }
    expect(hits).toEqual([]);
  });
});
