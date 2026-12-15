import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { IsoDaySchema, isRealDay } from "../isoDay";

describe("IsoDaySchema / isRealDay", () => {
  it("accepts a real day, leap days included", () => {
    for (const d of ["2026-11-01", "2028-02-29", "2026-12-31"]) {
      expect(IsoDaySchema.safeParse(d).success).toBe(true);
      expect(isRealDay(d)).toBe(true);
    }
  });

  it("refuses a day that doesn't exist, with a message that says so", () => {
    for (const d of ["2026-02-31", "2026-02-29", "2026-13-01", "2026-00-10", "2026-04-31"]) {
      const r = IsoDaySchema.safeParse(d);
      expect(r.success).toBe(false);
      expect(r.error?.issues[0]?.message).toBe("That date doesn't exist. Use a date like 2026-11-01.");
      expect(isRealDay(d)).toBe(false);
    }
  });

  it("refuses the wrong shape", () => {
    for (const d of ["2026-1-01", "11/01/2026", "2026-11-01T00:00:00Z", ""]) expect(IsoDaySchema.safeParse(d).success).toBe(false);
    expect(isRealDay(null)).toBe(false);
    expect(isRealDay(20261101)).toBe(false);
  });
});

/**
 * NO ROUTE CHECKS A DAY BY ITS PATTERN ALONE (audit 2026-12-15). /^\d{4}-\d{2}-\d{2}$/ let 2026-02-31 through: rolled
 * to March 3 by JavaScript, refused by Postgres as a 500. Routes use IsoDaySchema or isRealDay.
 */
function routes(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === "__tests__") continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) routes(p, out);
    else if (name === "route.ts") out.push(p);
  }
  return out;
}

describe("no route checks a day by its pattern alone", () => {
  it("every YYYY-MM-DD check in a route goes through IsoDaySchema or isRealDay", () => {
    const bare = "/^\\d{4}-\\d{2}-\\d{2}$/";
    const offenders = routes(join(process.cwd(), "src/app/api"))
      .filter((f) => readFileSync(f, "utf8").includes(bare))
      .map((f) => relative(process.cwd(), f));
    expect(offenders).toEqual([]);
  });
});
