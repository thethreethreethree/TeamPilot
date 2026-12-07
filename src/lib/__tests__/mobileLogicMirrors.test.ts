import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { isSalesCall } from "@/lib/coach/v5/salesOnly";
import { resolveCoachingMode } from "@/lib/coach/strategy/resolveCoachingMode";
import { BANDS, BAND_LABEL, STRONG_SESSION_THRESHOLD, bandFor } from "@/lib/coach/gamification/bands";
import { detectCaptureGap } from "@/lib/coach/v5/captureGap";
import { CALIBRATION_THRESHOLD, JUDGED_DIMENSIONS, computeCalibration } from "@/lib/coach/gamification/calibration";
import ts from "typescript";

/**
 * Drift guard for the phone app's copies of the website's decision rules (§2.2: a re-derived decision must mirror its
 * source and be tested against it). Sibling of mobileRoleMirrors.test.ts, which guards the role lists.
 *
 * The phone (mobile/ios-app) can't import the website's code, so these rules are written twice. Each phone file here
 * imports nothing, so this test loads the phone's actual functions and runs them against the website's on the same
 * inputs. A comparison of behaviour, not text: a reworded copy passes and a changed rule fails.
 *
 * LOADED BY HAND, NOT BY `import`. Vite transforms a file with its nearest tsconfig, which for a phone file is
 * mobile/ios-app/tsconfig.json, and that extends "expo/tsconfig.base" from the phone's own node_modules. CI never
 * installs those, so an `import` failed there ("Tsconfig not found", CI on 0304ec24) while passing on a machine that
 * has them. TypeScript's transpileModule strips the types without reading any tsconfig.
 *
 * Found 2026-12-07: the phone's own tests pinned each copy to fixed inputs, but nothing tied the copy to the website's
 * function, so a change on the website (a new session kind, a moved band edge) would pass both test suites.
 */

/**
 * A phone module whose only imports are `import type` (erased by the compiler), compiled from its source and
 * evaluated. A value import would need the phone's own module resolution, so it is refused rather than half-loaded.
 */
function phoneModule<T>(rel: string): T {
  const src = readFileSync(join(process.cwd(), "mobile/ios-app/src/lib", rel), "utf8");
  if (/^\s*import\s+(?!type\s)/m.test(src)) throw new Error(`${rel} imports a value; this loader handles only self-contained files`);
  const js = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const mod = { exports: {} as Record<string, unknown> };
  new Function("module", "exports", js)(mod, mod.exports);
  return mod.exports as T;
}

const phoneSales = phoneModule<{
  isSalesCall: (k: string | null | undefined) => boolean;
  NON_SALES_KINDS: readonly string[];
  NON_SALES_KINDS_FILTER: string;
}>("sales-only.ts");
const phonePoints = phoneModule<{
  BANDS: ReadonlyArray<{ band: string; min: number; max: number }>;
  BAND_LABEL: Record<string, string>;
  STRONG_SESSION_POINTS: number;
  bandFor: (p: number | null | undefined) => string | null;
}>("gamification/points.ts");

const phoneEmpty = phoneModule<{
  customerSideMissing: (s: unknown) => boolean;
}>("after-pitch-empty.ts");

const phoneCalibration = phoneModule<{
  JUDGED_DIMENSIONS: readonly string[];
  TRUST_THRESHOLD: number;
  dimensionTrustworthy: (d: number | null) => boolean;
  overallTrustworthy: (r: Array<{ trustworthy: boolean | null }>) => boolean | null;
}>("gamification/calibration.ts");

/** The session kinds the database allows, from the latest migration that constrains session_kind. */
function sessionKinds(): string[] {
  const dir = join(process.cwd(), "supabase/migrations");
  const re = /check\s*\(\s*session_kind\s+in\s*\(([^)]*)\)/i;
  const file = readdirSync(dir)
    .filter((f) => /^\d{4}_.*\.sql$/.test(f))
    .sort()
    .reverse()
    .find((f) => re.test(readFileSync(join(dir, f), "utf8")));
  if (!file) throw new Error("no migration constrains session_kind");
  const m = re.exec(readFileSync(join(dir, file), "utf8"))!;
  return [...m[1]!.matchAll(/'([^']+)'/g)].map((x) => x[1]!);
}

describe("phone sales-call rule matches the website's (sales-only.ts ↔ salesOnly.ts)", () => {
  const kinds = sessionKinds();

  it("reads the database's kinds", () => {
    expect(kinds).toContain("sales");
    expect(kinds.length).toBeGreaterThanOrEqual(3);
  });

  it("gives the same verdict on every kind, a missing kind and an unknown one", () => {
    for (const k of [...kinds, null, undefined, "", "unknown", "SALES"]) {
      expect(phoneSales.isSalesCall(k), String(k)).toBe(isSalesCall(k));
    }
  });

  it("NON_SALES_KINDS is exactly the database kinds the website doesn't coach as sales", () => {
    const nonSales = kinds.filter((k) => resolveCoachingMode(k) !== "sales").sort();
    expect([...phoneSales.NON_SALES_KINDS].sort()).toEqual(nonSales);
    expect(phoneSales.NON_SALES_KINDS_FILTER).toBe(`(${phoneSales.NON_SALES_KINDS.join(",")})`);
  });
});

describe("phone points bands match the website's (gamification/points.ts ↔ coach/gamification/bands.ts)", () => {
  it("same bands, same edges, same order", () => {
    expect(phonePoints.BANDS.map(({ band, min, max }) => ({ band, min, max }))).toEqual(
      BANDS.map(({ band, min, max }) => ({ band, min, max })),
    );
  });

  it("same labels", () => {
    expect(phonePoints.BAND_LABEL).toEqual(BAND_LABEL);
  });

  it("same strong-session line", () => {
    expect(phonePoints.STRONG_SESSION_POINTS).toBe(STRONG_SESSION_THRESHOLD);
  });

  it("same band for every score, fractions and out-of-range values included", () => {
    const scores = [-5, 0, 39, 39.4, 39.5, 40, 59, 60, 79, 79.5, 80, 89, 89.5, 90, 100, 120];
    for (let p = 0; p <= 100; p++) scores.push(p);
    for (const p of scores) expect(phonePoints.bandFor(p), String(p)).toBe(bandFor(p));
  });

  it("the phone's one deliberate difference: no score is no band (the website's bandFor takes only numbers)", () => {
    expect(phonePoints.bandFor(null)).toBeNull();
    expect(phonePoints.bandFor(undefined)).toBeNull();
    expect(phonePoints.bandFor(Number.NaN)).toBeNull();
  });
});

describe("phone capture-gap rule matches the website's (after-pitch-empty.ts ↔ coach/v5/captureGap.ts)", () => {
  // Score lists as the scoring engine writes them: each key once; talk_ratio's caveat is `true` when the customer side
  // carried no words (salesScore.ts) and absent otherwise.
  const lists: Array<Array<{ key: string; caveat?: boolean }>> = [
    [],
    [{ key: "talk_ratio", caveat: true }],
    [{ key: "talk_ratio", caveat: true }, { key: "question_rate" }],
    [{ key: "question_rate" }, { key: "talk_ratio", caveat: true }],
    [{ key: "talk_ratio" }],
    [{ key: "talk_ratio", caveat: false }, { key: "question_rate" }],
    [{ key: "question_rate", caveat: true }],
    [{ key: "opener" }, { key: "close" }],
  ];

  it("the phone says 'customer's side missing' exactly when the website detects that gap", () => {
    for (const scores of lists) {
      for (const hasSignal of [true, false]) {
        const summary = { hasSignal, narrative: { hasSignal }, scores };
        expect(phoneEmpty.customerSideMissing(summary), JSON.stringify(summary)).toBe(
          detectCaptureGap(summary) === "customer-missing",
        );
      }
    }
  });

  it("no summary is no gap on the phone (the website's function is only called with one)", () => {
    expect(phoneEmpty.customerSideMissing(null)).toBe(false);
  });
});

describe("phone calibration verdicts match the website's (gamification/calibration.ts ↔ coach/gamification/calibration.ts)", () => {
  it("same judged dimensions and the same threshold", () => {
    expect([...phoneCalibration.JUDGED_DIMENSIONS]).toEqual([...JUDGED_DIMENSIONS]);
    expect(phoneCalibration.TRUST_THRESHOLD).toBe(CALIBRATION_THRESHOLD);
  });

  it("same per-dimension and overall verdict on reports the website computes, edges included", () => {
    // Differences chosen to land on, just under and just over the line after the website's one-decimal rounding.
    const diffs = [0, 1, 1.4, 1.5, 1.54, 1.55, 1.6, 2, 7];
    const cases: Array<Array<Partial<Record<(typeof JUDGED_DIMENSIONS)[number], number>>>> = [
      [], // nothing scored: overall is null, not false
      ...diffs.map((d) => [{ opener: d }]), // one dimension measured, the rest unmeasured
      [{ opener: 1, tone: 3 }], // one good, one bad
      [{ opener: 1, objection: 1, tone: 1, close: 1, next_step: 1.5 }],
      [{ opener: 1 }, { opener: 2 }], // averaged: 1.5
      [{ opener: 1 }, { opener: 2.2 }], // averaged: 1.6
    ];
    for (const humanDiffs of cases) {
      const pairs = humanDiffs.map((h, i) => ({
        sessionId: `s${i}`,
        human: Object.fromEntries(Object.entries(h).map(([k, v]) => [k, 5 + v])),
        model: Object.fromEntries(Object.keys(h).map((k) => [k, 5])),
      }));
      const report = computeCalibration(pairs);
      for (const d of report.perDimension) {
        if (d.meanAbsDiff !== null) {
          expect(phoneCalibration.dimensionTrustworthy(d.meanAbsDiff), `${d.dimension} ${d.meanAbsDiff}`).toBe(d.trustworthy);
        }
      }
      expect(phoneCalibration.overallTrustworthy(report.perDimension), JSON.stringify(humanDiffs)).toBe(report.overallTrustworthy);
    }
  });

  it("an unmeasured dimension is never trustworthy on the phone's helper (the screen renders the server's null instead)", () => {
    expect(phoneCalibration.dimensionTrustworthy(null)).toBe(false);
  });
});
