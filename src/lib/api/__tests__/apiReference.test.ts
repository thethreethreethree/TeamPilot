import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { API_REFERENCE } from "../apiReference";

/** F34.2: the reference and the route files must name the same endpoints and methods — in both directions. */
const ROOT = join(process.cwd(), "src/app/api/v1");
function routes(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? routes(p) : n === "route.ts" ? [p] : [];
  });
}
const inCode = routes(ROOT).flatMap((file) => {
  const path = "/api/v1/" + relative(ROOT, file).split(sep).slice(0, -1).join("/").replace(/\[(\w+)\]/g, "{$1}");
  const methods = [...readFileSync(file, "utf8").matchAll(/export async function (GET|POST|PUT|PATCH|DELETE)\b/g)].map((m) => m[1]);
  return methods.map((m) => `${m} ${path}`);
});
const inReference = API_REFERENCE.map((e) => `${e.method} ${e.path}`);

describe("API reference (F34.2)", () => {
  it("found the route files (the scan itself works)", () => {
    expect(inCode.length).toBeGreaterThan(10);
    expect(inCode).toContain("GET /api/v1/calls/{id}");
  });
  it("every endpoint in the code is in the reference", () => {
    expect(inCode.filter((x) => !inReference.includes(x))).toEqual([]);
  });
  it("every endpoint in the reference exists in the code", () => {
    expect(inReference.filter((x) => !inCode.includes(x))).toEqual([]);
  });
  it("no endpoint is listed twice", () => {
    expect(new Set(inReference).size).toBe(inReference.length);
  });
});
