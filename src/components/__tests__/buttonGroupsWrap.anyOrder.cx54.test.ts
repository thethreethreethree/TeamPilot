import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";

/**
 * cx54 (survivor M19): the shipped guard matches only the literal "inline-flex overflow-hidden", in src/components. A
 * group written "overflow-hidden inline-flex", or with classes between ("inline-flex rounded-md border overflow-hidden"),
 * or under src/app, clips the same way and passes it. This order-insensitive version over src/components AND src/app
 * fails today on the groups the patch left: src/app/dashboard/sales-coach/kpi/page.tsx (the "Period" group and the
 * Company/Mine toggle) and src/components/sales-coach/TeamTrainingBriefPanel.tsx (Day/Week).
 */
const ROOT = join(__dirname, "..", "..");
function tsx(dir: string, out: string[] = []): string[] {
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (n === "__tests__" || n === "node_modules") continue;
    if (statSync(p).isDirectory()) tsx(p, out);
    else if (n.endsWith(".tsx")) out.push(p);
  }
  return out;
}
describe("button groups wrap, whatever the class order (cx54)", () => {
  it("no inline-flex + overflow-hidden className without flex-wrap", () => {
    const hits = [join(ROOT, "components"), join(ROOT, "app")].flatMap((d) => tsx(d)).flatMap((p) =>
      readFileSync(p, "utf8").split("\n").flatMap((l, i) => {
        for (const m of l.matchAll(/className=(?:"([^"]*)"|\{`([^`]*)`\})/g)) {
          const cls = (m[1] ?? m[2] ?? "").split(/\s+/);
          if (cls.includes("inline-flex") && cls.includes("overflow-hidden") && !cls.includes("flex-wrap")) return [`${relative(ROOT, p)}:${i + 1}`];
        }
        return [];
      }),
    );
    expect(hits).toEqual([]);
  });
});
