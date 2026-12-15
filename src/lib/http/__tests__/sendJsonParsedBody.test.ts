import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

/**
 * sendJson returns the body already parsed (`res.j` is an object, typed any). Treating it as the promise res.json()
 * returns (`res.j.catch(...)`) compiles and throws at run time: the banking page posted the entry, then crashed before
 * its toast and left the screen busy (audit 2026-12-15). This scan keeps the pattern out of src.
 */
function files(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) {
      if (name !== "node_modules" && name !== "__tests__") files(p, out);
    } else if (/\.(ts|tsx)$/.test(name)) out.push(p);
  }
  return out;
}

describe("sendJson's parsed body is never used as a promise", () => {
  it("no source file calls .catch or .then on res.j", () => {
    const hits = files(join(process.cwd(), "src")).filter((f) => /\.j\s*\.\s*(catch|then)\s*\(/.test(readFileSync(f, "utf8")));
    expect(hits).toEqual([]);
  });
});
