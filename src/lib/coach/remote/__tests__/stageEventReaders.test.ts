import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

/**
 * 0446: a deal's stage events are read through remote_prospect_events_now, where each stage's label is its name today —
 * so a renamed stage moves its whole history with it. A reader of the raw log would see "Discovery" and "Qualify" as two
 * stages and count a rename as a move. Raw reads are allowed only where no stage is read (named below, with why).
 */
const RAW_OK: Record<string, string> = {
  "src/app/api/coach/remote/forecast/route.ts": "forecast_category events only",
  "src/app/api/coach/remote/usage/route.ts": "who acted when; no values read",
  "src/app/api/coach/remote/prospects/[pid]/route.ts": "the raw read is the latest forecast_category; its history read uses _now",
  "src/lib/coach/remote/prospects.ts": "forecast_category events only (the deal board's category column, C-DEAL-10)",
};
const walk = (d: string): string[] =>
  readdirSync(d).flatMap((f) => {
    const p = join(d, f);
    return statSync(p).isDirectory() ? (f === "__tests__" ? [] : walk(p)) : /\.tsx?$/.test(f) ? [p] : [];
  });

describe("stage event readers use the resolved log (0446)", () => {
  it("no file reads the raw event log except the named ones", () => {
    const raw = walk(join(process.cwd(), "src"))
      .filter((p) => /from\("remote_prospect_events"\)\s*\.select\(/.test(readFileSync(p, "utf8")))
      .map((p) => p.slice(process.cwd().length + 1));
    expect(raw.filter((p) => !(p in RAW_OK))).toEqual([]);
  });
  it("in the pipeline list the raw read is only the forecast category", () => {
    const src = readFileSync(join(process.cwd(), "src/lib/coach/remote/prospects.ts"), "utf8");
    const raws = [...src.matchAll(/from\("remote_prospect_events"\)\.select\([^\n]*/g)].map((m) => m[0]);
    expect(raws.length).toBe(1);
    expect(raws[0]).toContain('"forecast_category"');
  });
  it("in the deal route the raw read is only the forecast category", () => {
    const src = readFileSync(join(process.cwd(), "src/app/api/coach/remote/prospects/[pid]/route.ts"), "utf8");
    const raws = [...src.matchAll(/from\("remote_prospect_events"\)\s*\.select\([^\n]*/g)].map((m) => m[0]);
    expect(raws.length).toBe(1);
    expect(raws[0]).toContain('"forecast_category"');
  });
});
