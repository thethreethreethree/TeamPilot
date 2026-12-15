import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { readJsonObject, NotAJsonObject } from "../readJsonObject";

const body = (raw: string) => new Request("http://t/x", { method: "POST", body: raw });

describe("readJsonObject", () => {
  it("returns an object or an array as parsed", async () => {
    expect(await readJsonObject(body('{"a":1}'))).toEqual({ a: 1 });
    expect(await readJsonObject(body("[1,2]"))).toEqual([1, 2]);
  });

  it("throws for null and every primitive, as a malformed body does", async () => {
    for (const raw of ["null", "42", '"x"', "true"]) {
      await expect(readJsonObject(body(raw))).rejects.toBeInstanceOf(NotAJsonObject);
    }
    await expect(readJsonObject(body("{nope"))).rejects.toThrow();
  });
});

/**
 * NO ROUTE PARSES A BODY WITH req.json() (audit 2026-12-15). A body of `null` parsed fine and the route then read a
 * field off it: an unhandled 500 on 51 routes. Routes parse with readJsonObject (or readBody, whose schema refuses a
 * non-object). /api/mcp answers a non-object with its own JSON-RPC error.
 */
const ALLOWED = new Set(["src/app/api/mcp/route.ts"]);

function routes(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === "__tests__") continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) routes(p, out);
    else if (name === "route.ts") out.push(p);
  }
  return out;
}

describe("no route parses a body with req.json()", () => {
  it("every route uses readJsonObject or readBody", () => {
    const offenders = routes(join(process.cwd(), "src/app/api"))
      .map((f) => relative(process.cwd(), f))
      .filter((f) => !ALLOWED.has(f) && /\b(req|request)\.json\(\)/.test(readFileSync(f, "utf8")));
    expect(offenders).toEqual([]);
  });

  it("the allow list holds only files that still need it", () => {
    for (const f of ALLOWED) expect(readFileSync(join(process.cwd(), f), "utf8")).toMatch(/\breq\.json\(\)/);
  });
});
