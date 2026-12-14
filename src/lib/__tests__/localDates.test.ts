import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

/**
 * A SCREEN'S "TODAY" IS THE VIEWER'S DAY (2026-12-15).
 *
 * `new Date().toISOString().slice(0, 10)` is the UTC date: a US evening reads tomorrow, an Asian morning yesterday.
 * The competition form pre-filled its dates that way while submitting them as local days. Screens use the local
 * date (`toLocaleDateString("en-CA")`, as TaskGateEditor and AdaptiveKnowledgePanel already do). A UTC day is right
 * only where the other side counts in UTC too; each such use is listed here with why.
 */
const UTC_ON_PURPOSE: Record<string, string> = {
  "src/app/dashboard/admin/ai-cost/page.tsx": "AI cost is reported per UTC day, matching the ledger's day buckets",
  "src/components/sales-coach/KeywordTrackers.tsx": "fallback only when the company's own day is missing",
  "src/components/remote-sales/TeamCallStats.tsx": "a search link's from-day; a one-day edge at most",
  "src/components/remote-sales/DealBrief.tsx": "compared with call days that are themselves UTC days",
};

function files(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === "__tests__" || name.startsWith(".")) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) files(p, out);
    else if (name.endsWith(".tsx")) out.push(p);
  }
  return out;
}

describe("a screen's today is the viewer's day", () => {
  it("no screen derives a day from the UTC date unless listed", () => {
    const offenders: string[] = [];
    for (const f of files(join(process.cwd(), "src"))) {
      const rel = relative(process.cwd(), f);
      if (UTC_ON_PURPOSE[rel]) continue;
      const code = readFileSync(f, "utf8").split("\n").filter((l) => !/^\s*(\/\/|\*|\{\/\*)/.test(l)).join("\n");
      if (/toISOString\(\)\.slice\(0,\s*10\)/.test(code)) offenders.push(rel);
    }
    expect(offenders).toEqual([]);
  });

  // Review 2026-12-15: a stored instant shown as its first ten characters is its UTC date — a member who joined,
  // a decision made or a meeting held on a US evening read as the next day. Screens format it in a zone.
  it("no screen shows a timestamp's UTC date or time by slicing it", () => {
    const offenders: string[] = [];
    for (const f of files(join(process.cwd(), "src"))) {
      const rel = relative(process.cwd(), f);
      const code = readFileSync(f, "utf8").split("\n").filter((l) => !/^\s*(\/\/|\*|\{\/\*)/.test(l)).join("\n");
      // …and its UTC clock time, sliced to 16 or 19 characters with the "T" swapped for a space.
      if (/[A-Za-z_](At|_at)\??\.slice\(0,\s*10\)|\.slice\(0,\s*(16|19)\)\.replace\("T",\s*" "\)/.test(code)) offenders.push(rel);
    }
    expect(offenders).toEqual([]);
  });

  it("every listed exception still exists, so a stale entry is removed", () => {
    for (const f of Object.keys(UTC_ON_PURPOSE)) {
      expect(readFileSync(join(process.cwd(), f), "utf8")).toMatch(/toISOString\(\)\.slice\(0,\s*10\)/);
    }
  });
});
