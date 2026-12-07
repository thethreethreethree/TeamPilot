import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join, posix } from "node:path";
import { isSalesCall } from "@/lib/coach/v5/salesOnly";
import { resolveCoachingMode } from "@/lib/coach/strategy/resolveCoachingMode";
import { BANDS, BAND_LABEL, STRONG_SESSION_THRESHOLD, bandFor } from "@/lib/coach/gamification/bands";
import { competitionRanks } from "@/lib/coach/gamification/competitionRank";
import { calculateDayTarget, dialFill, DOORS_CEILING, DOORS_FLOOR, STARTER_CLOSE_RATIO, STARTER_CONTACT_RATIO } from "@/lib/coach/doorlog/dayTarget";
import { transcriptHasSpeech } from "@/lib/coach/doorlog/speechPresence";
import { transcriptVoices } from "@/lib/coach/v5/transcriptVoices";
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
 * A phone module, compiled from its source and evaluated. `import type` is erased by the compiler; a relative import
 * of another phone file is loaded the same way. Anything else (the phone's "@/" alias, a package) would need the
 * phone's own module resolution and install, so it throws rather than half-loading.
 */
const phoneCache = new Map<string, unknown>();
function phoneModule<T>(rel: string): T {
  const key = posix.normalize(rel);
  if (phoneCache.has(key)) return phoneCache.get(key) as T;
  const src = readFileSync(join(process.cwd(), "mobile/ios-app/src/lib", key), "utf8");
  const js = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const mod = { exports: {} as Record<string, unknown> };
  phoneCache.set(key, mod.exports);
  const load = (spec: string) => {
    if (!spec.startsWith("./") && !spec.startsWith("../")) throw new Error(`${key} imports ${spec}; only relative phone files can be loaded here`);
    return phoneModule(`${posix.join(posix.dirname(key), spec)}.ts`);
  };
  new Function("module", "exports", "require", js)(mod, mod.exports, load);
  phoneCache.set(key, mod.exports);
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

type PhoneBoardRow = {
  agentId: string;
  fullName: string | null;
  sessions: number;
  totalPoints: number;
  avgPoints: number;
  bestPoints: number;
  deals: number;
};
const phoneBoard = phoneModule<{
  rank: (rows: PhoneBoardRow[], me: string | null) => Array<PhoneBoardRow & { rank: number; band: string | null }>;
}>("gamification/leaderboard.ts");
const phoneFormat = phoneModule<{ OUTCOMES: string[] }>("format.ts");

type DayIn = { salesGoal: number; closeRatio: number | null; contactRatio: number | null; qualified: boolean };
const phoneDay = phoneModule<{
  STARTER_CLOSE_RATIO: number;
  STARTER_CONTACT_RATIO: number;
  DOORS_FLOOR: number;
  DOORS_CEILING: number;
  calculateDayTarget: (i: DayIn) => unknown;
  dialFill: (count: number, target: number) => number;
}>("doors/day-target.ts");
const phoneSpeech = phoneModule<{ hasSpeech: (t: string | null | undefined) => boolean }>("audio/speech-presence.ts");
type Seg = { speaker: string; text: string; source?: string | null; speaker_cluster?: string | null };
const phoneVoices = phoneModule<{
  voicesFromTranscript: (s: Seg[]) => Array<{ speakerId: string; sample: string }> | null;
}>("audio/relabel-unknown.ts");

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

describe("phone leaderboard ranks match the website's (gamification/leaderboard.ts ↔ competitionRank.ts and the database function)", () => {
  const row = (agentId: string, totalPoints: number, avgPoints: number, sessions: number): PhoneBoardRow => ({
    agentId, fullName: agentId, sessions, totalPoints, avgPoints, bestPoints: avgPoints, deals: 0,
  });

  it("the phone sorts on the database function's keys, in its directions", () => {
    // The latest migration that (re)creates the function: its ORDER BY is the board's order.
    const dir = join(process.cwd(), "supabase/migrations");
    const def = /create or replace function (public\.)?gamification_leaderboard\s*\(/i;
    const file = readdirSync(dir).filter((f) => /^\d{4}_.*\.sql$/.test(f)).sort().reverse()
      .find((f) => def.test(readFileSync(join(dir, f), "utf8")));
    expect(file, "no migration creates gamification_leaderboard").toBeDefined();
    const sql = readFileSync(join(dir, file!), "utf8").slice(readFileSync(join(dir, file!), "utf8").search(def));
    expect(sql).toMatch(/order by coalesce\(p\.total_points, 0\) desc, coalesce\(p\.avg_points, 0\) desc, coalesce\(p\.sessions, 0\) asc;/);
    // Rows arriving in reverse still come out in that order: total desc, then average desc, then fewer sessions.
    const rows = [row("c", 100, 50, 2), row("b", 100, 50, 1), row("d", 100, 60, 3), row("a", 200, 40, 5)];
    expect(phoneBoard.rank(rows, null).map((r) => r.agentId)).toEqual(["a", "d", "b", "c"]);
  });

  it("same rank numbers as the website's competitionRanks on the same ordered board, ties included", () => {
    const boards: PhoneBoardRow[][] = [
      [],
      [row("a", 90, 90, 1)],
      [row("a", 300, 75, 4), row("b", 200, 66, 3), row("c", 200, 50, 4), row("d", 100, 50, 2)], // 1, 2, 2, 4
      [row("a", 50, 50, 1), row("b", 50, 50, 1), row("c", 50, 25, 2)], // 1, 1, 1
      [row("a", 10, 10, 1), row("b", 0, 0, 0), row("c", 0, 0, 0)], // 1, 2, 2
      [row("a", 400, 80, 5), row("b", 300, 60, 5), row("c", 300, 60, 5), row("d", 300, 50, 6), row("e", 10, 10, 1)],
    ];
    for (const board of boards) {
      const ranked = phoneBoard.rank(board, null);
      const web = competitionRanks(ranked.map((r) => ({ total_points: String(r.totalPoints) })));
      expect(ranked.map((r) => r.rank), JSON.stringify(board)).toEqual(web);
    }
  });
});

describe("phone outcome list matches the website's (format.ts ↔ SALES_OUTCOMES in data/salesCoach.ts)", () => {
  it("same outcomes, same order", () => {
    // Read as text: salesCoach.ts is server-only and cannot be imported here.
    const src = readFileSync(join(process.cwd(), "src/lib/data/salesCoach.ts"), "utf8");
    const m = /export const SALES_OUTCOMES[^=]*=\s*\[([^\]]*)\]/.exec(src);
    expect(m, "SALES_OUTCOMES not found in salesCoach.ts").not.toBeNull();
    const web = [...m![1]!.matchAll(/"([^"]+)"/g)].map((x) => x[1]);
    expect(web.length).toBeGreaterThanOrEqual(5);
    expect(phoneFormat.OUTCOMES).toEqual(web);
  });
});

describe("phone door-day targets match the website's (doors/day-target.ts ↔ coach/doorlog/dayTarget.ts)", () => {
  it("same starter ratios and door bounds", () => {
    expect(phoneDay.STARTER_CLOSE_RATIO).toBe(STARTER_CLOSE_RATIO);
    expect(phoneDay.STARTER_CONTACT_RATIO).toBe(STARTER_CONTACT_RATIO);
    expect(phoneDay.DOORS_FLOOR).toBe(DOORS_FLOOR);
    expect(phoneDay.DOORS_CEILING).toBe(DOORS_CEILING);
  });

  it("same targets for every kind of input: no goal, starter, own ratios, unusable ratios, floor and ceiling", () => {
    const ratios = [null, 0, -0.1, Number.NaN, Number.POSITIVE_INFINITY, 0.05, 0.111, 0.25, 0.5, 1];
    const goals = [-1, 0, 0.2, 1, 2, 3.5, 10, 40];
    for (const salesGoal of goals)
      for (const closeRatio of ratios)
        for (const contactRatio of ratios)
          for (const qualified of [true, false]) {
            const input = { salesGoal, closeRatio, contactRatio, qualified };
            expect(phoneDay.calculateDayTarget(input), JSON.stringify(input)).toEqual(calculateDayTarget(input));
          }
  });

  it("same dial fill, overshoot and no target included", () => {
    for (const [c, t] of [[0, 0], [5, 0], [0, 80], [40, 80], [80, 80], [95, 80], [-3, 10], [3, -10], [5, Number.NaN]] as const) {
      expect(phoneDay.dialFill(c, t), `${c}/${t}`).toBe(dialFill(c, t));
    }
  });
});

describe("phone speech detection matches the website's (audio/speech-presence.ts ↔ coach/doorlog/speechPresence.ts)", () => {
  it("same verdict on words, sound annotations, punctuation and other scripts", () => {
    const texts = [null, undefined, "", "   ", "Hi there", "[clicking]", "(laughs)", "*door closes*", "[music] (applause)",
      "...", "—!?", "[noise] hello", "¿Qué?", "你好", "42", "[unclosed", "(a) b", "*", "[x](y)*z*", "ok."];
    for (const t of texts) expect(phoneSpeech.hasSpeech(t), String(t)).toBe(transcriptHasSpeech(t));
  });
});

describe("phone voice list matches the website's (audio/relabel-unknown.ts ↔ coach/v5/transcriptVoices.ts)", () => {
  const seg = (speaker: string, text: string, cluster: string | null, source: string | null = null): Seg => ({
    speaker, text, source, speaker_cluster: cluster,
  });
  const cases: Seg[][] = [
    [],
    [seg("unknown", "Hello", "A")], // one voice
    [seg("unknown", "Hello", "A"), seg("unknown", "Hi", "B")], // two voices
    [seg("unknown", "[clicking]", "A"), seg("unknown", "Hi", "B"), seg("unknown", "Real words", "A")], // sample skips noise
    [seg("unknown", "Hello", "A"), seg("unknown", "Hi", "B"), seg("unknown", "Yo", "C")],
    [seg("unknown", "Hello", "A"), seg("agent", "Hi", "B")], // already attributed
    [seg("unknown", "Hello", "A"), seg("unknown", "Hi", "B", "manual")], // already answered
    [seg("unknown", "Hello", "A"), seg("unknown", "Hi", null)], // a line without a voice id
    [seg("unknown", "[noise]", "A"), seg("unknown", "Hi", "B")], // a voice with no words gets an empty sample
    [seg("unknown", "x".repeat(300), "A"), seg("unknown", "Hi", "B")], // sample capped at 200
  ];

  it("same voices, in the same order, with the same sample, or null in the same cases", () => {
    for (const segs of cases) {
      const web = transcriptVoices(segs.map((x) => ({ speaker: x.speaker, text: x.text, source: x.source, speakerCluster: x.speaker_cluster })));
      const phone = phoneVoices.voicesFromTranscript(segs);
      expect(phone, JSON.stringify(segs)).toEqual(web === null ? null : web.map((v) => ({ speakerId: v.cluster, sample: v.sample })));
    }
  });
});
