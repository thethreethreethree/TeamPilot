import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

/**
 * A WIDE TABLE SCROLLS ON A PHONE (audit 2026-12-15).
 *
 * html and body carry `overflow-x: hidden` (globals.css) so the page never scrolls sideways on iOS. The cost: a table
 * wider than the screen is cut off at the right edge with no way to reach its last columns — on the finance tables
 * those are the amounts and the actions. Every table with five or more header cells sits inside an `overflow-x`
 * container (within the few lines above it) or lays itself out as blocks on small screens (`block … sm:table`).
 */
const MIN_COLUMNS = 5;

function files(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === "__tests__" || name.startsWith(".")) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) files(p, out);
    else if (name.endsWith(".tsx")) out.push(p);
  }
  return out;
}

/** Header cells in the table that starts at `start`: literal <th> plus a mapped <th> counted as several. */
function headerCells(code: string, start: number): number {
  const end = code.indexOf("</table>", start);
  const seg = code.slice(start, end < 0 ? undefined : end);
  const head = seg.includes("</thead>") ? seg.slice(0, seg.indexOf("</thead>")) : seg.slice(0, 2000);
  return (head.match(/<th\b/g) ?? []).length + (head.match(/\.map\(\([^)]*\) => <th/g) ?? []).length * 3;
}

describe("a wide table scrolls on a phone", () => {
  it("every table with five or more columns is in an overflow-x container or stacks on small screens", () => {
    const offenders: string[] = [];
    for (const f of files(join(process.cwd(), "src"))) {
      const code = readFileSync(f, "utf8");
      if (!code.includes("<table")) continue;
      const lines = code.split("\n");
      for (const m of code.matchAll(/<table\b[^>]*>/g)) {
        const at = m.index ?? 0;
        const line = code.slice(0, at).split("\n").length - 1;
        const above = lines.slice(Math.max(0, line - 8), line + 1).join("\n");
        if (/overflow-x-auto|overflow-auto|overflow-x-scroll/.test(above)) continue;
        if (/\bblock\b[^"]*\bsm:table\b/.test(m[0])) continue;
        if (headerCells(code, at) >= MIN_COLUMNS) offenders.push(`${relative(process.cwd(), f)}:${line + 1}`);
      }
    }
    expect(offenders).toEqual([]);
  });
});
