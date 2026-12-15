import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

/**
 * AN ID IN THE PATH IS CHECKED BEFORE IT REACHES THE DATABASE (2026-12-15).
 *
 * A route like /api/finance/ar/invoices/[id] passed any id to Postgres, which rejects a malformed one as invalid uuid
 * syntax; the route's honest error handling then answered 500 "something broke" for what is a not-found — a
 * truncated link, a mistyped id. 61 routes were covered by the shared session loader; 57 more now check the id with
 * isUuid. A route whose bracketed segment is an id ([id], [fileId], [itemId]…) must check it, or reach it only
 * through getSession, which does.
 */
const ALLOW = new Set<string>([]);

function routes(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === "__tests__") continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) routes(p, out);
    else if (name === "route.ts") out.push(p);
  }
  return out;
}

describe("an id in the path is checked before it reaches the database", () => {
  it("every id route checks its id", () => {
    const offenders: string[] = [];
    for (const f of routes(join(process.cwd(), "src/app/api"))) {
      const rel = relative(process.cwd(), f);
      if (!/\[(id|\w+Id)\]/.test(rel) || ALLOW.has(rel)) continue;
      const src = readFileSync(f, "utf8");
      if (!/isUuid\(|UUID|\[0-9a-f-\]\{36\}|getSession\(|z\.string\(\)\.uuid/.test(src)) offenders.push(rel);
    }
    expect(offenders).toEqual([]);
  });

  it("every route that reads an id from the query string checks it", () => {
    const offenders: string[] = [];
    for (const f of routes(join(process.cwd(), "src/app/api"))) {
      const rel = relative(process.cwd(), f);
      const src = readFileSync(f, "utf8");
      if (!/searchParams\.get\("(\w*Id|id)"\)/.test(src)) continue;
      if (!/isUuid\(|UUID|\[0-9a-f-\]\{36\}|z\.string\(\)\.uuid/.test(src)) offenders.push(rel);
    }
    expect(offenders).toEqual([]);
  });
});
