import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

/**
 * AN API ROUTE NEVER SENDS A CAUGHT ERROR'S OWN TEXT (audit 2026-12-15).
 *
 * Four Care inbox AI routes still sent `detail: err.message`, the AI provider's raw reply, after the founder's
 * 2026-09-30 rule ("our own sentence, detail in logs"), and the files route sent the database's text after an upload.
 * The shape they shared: `const x = err instanceof Error ? err.message : String(err)` and then `x` inside the JSON
 * reply. Typed errors written for people (`if (e instanceof TrackerError) return … e.message`) are a different shape
 * and stay allowed; AI failures go through aiFailureDetail / llmPublicMessage.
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

const CAUGHT = /const (\w+) = (err|e|error|ex) instanceof Error \? \2\.message : String\(\2\);/g;

describe("an API route never sends a caught error's own text", () => {
  it("no route puts a caught error's message into its JSON reply", () => {
    const offenders: string[] = [];
    for (const f of routes(join(process.cwd(), "src/app/api"))) {
      const src = readFileSync(f, "utf8");
      for (const m of src.matchAll(CAUGHT)) {
        const after = src.slice(m.index! + m[0].length, m.index! + m[0].length + 700);
        const reply = after.indexOf("NextResponse.json(");
        if (reply < 0) continue;
        if (new RegExp(`\\b${m[1]}\\b`).test(after.slice(reply, reply + 300))) {
          offenders.push(`${relative(process.cwd(), f)}:${src.slice(0, m.index).split("\n").length}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });
});
