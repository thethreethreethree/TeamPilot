import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { ENGINE_LABEL, engineLabel } from "../engineLabels";

/** AI usage meter (0403): every engine the code attributes a call to has a name, so the meter never shows a raw id. */
function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) return f === "__tests__" || f === "node_modules" ? [] : files(p);
    return /\.(ts|tsx)$/.test(f) ? [p] : [];
  });
}
describe("engine labels", () => {
  it("every engine attributed in the code has a name", () => {
    const engines = new Set<string>();
    for (const f of files(join(process.cwd(), "src"))) {
      for (const m of readFileSync(f, "utf8").matchAll(/engine:\s*["']([a-z_]+)["']/g)) engines.add(m[1]!);
    }
    engines.delete("test");
    expect(engines.size).toBeGreaterThan(20);
    expect([...engines].filter((e) => !(e in ENGINE_LABEL)).sort()).toEqual([]);
  });
  it("an unknown engine is made readable, never blank", () => {
    expect(engineLabel("rss_new_thing")).toBe("new thing");
    expect(engineLabel("pitch_score")).toBe("Scoring calls");
  });
});
