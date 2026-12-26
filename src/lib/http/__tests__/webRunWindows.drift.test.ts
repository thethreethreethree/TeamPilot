import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import * as W from "../webRunWindows";

/**
 * Each screen holds a lost answer for its route's time limit plus the margin (sweep 2026-12-26), so each constant must
 * equal the `export const maxDuration` its route file declares. Read from the route files, not restated.
 */
const ROOT = path.resolve(__dirname, "../../../app/api");
const PAIRS: Array<[keyof typeof W, string]> = [
  ["BRIEFING_RUN_MAX_S", "ai/briefing/stream/route.ts"],
  ["DECISION_DIALOGUE_MAX_S", "ai/decision-dialogue/route.ts"],
  ["CARE_TOOL_MAX_S", "care/agent/conversations/[id]/dissect/route.ts"],
  ["CARE_TOOL_MAX_S", "care/agent/conversations/[id]/summarize/route.ts"],
  ["CHAT_SUMMARIZE_MAX_S", "chat/summarize/route.ts"],
  ["OUTSIDE_VIEW_MAX_S", "diagnosis/outside-view/route.ts"],
  ["RIPPLE_TRACE_MAX_S", "diagnosis/ripple-trace/route.ts"],
  ["DISSECT_ANALYZE_MAX_S", "dissect/analyze/route.ts"],
  ["TIMEOFF_EVALUATE_MAX_S", "schedule/timeoff/evaluate/route.ts"],
  ["MATERIAL_MAX_S", "coach/sales-session/coaching-material/route.ts"],
  ["FROM_PITCH_MAX_S", "coach/sales-session/practice-scenario/from-pitch/route.ts"],
  ["SCORES_MAX_S", "coach/sales-session/[id]/summary-scores/route.ts"],
  ["RESPOND_MAX_S", "chat/topic-decisions/[id]/respond/route.ts"],
];

describe.each(PAIRS)("%s", (name, file) => {
  it(`equals the maxDuration of ${file}`, () => {
    const m = /export const maxDuration = (\d+);/.exec(readFileSync(path.join(ROOT, file), "utf8"));
    expect(m).not.toBeNull();
    expect(W[name]).toBe(Number(m![1]));
  });
});

/**
 * RUN_CLAIMS (review round 49, CLAUDE.md §2.2): the one answer to "does this route take a run claim?" that the screens
 * read. Each listed handler is read from its route file: it takes a claim exactly when the entry says so, and its
 * maxDuration is the entry's. Every handler under src/app/api that takes a claim is listed, so a route that starts
 * claiming cannot leave its screens releasing a 504 before the claim goes stale.
 */
const SRC = path.resolve(__dirname, "../../..");
const CLAIM_CALL = /\b(?:withAiRunClaim|claimAiRunStream|claimRunPastAnswer)\(|scope: "ai_run"/;
const HANDLER = /export\s+(?:async\s+)?function\s+(GET|POST|PUT|PATCH|DELETE)\s*\(|export\s+const\s+(GET|POST|PUT|PATCH|DELETE)\s*=/g;

function walk(dir: string, keep: (f: string) => boolean): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return e.name === "__tests__" || e.name === "node_modules" ? [] : walk(p, keep);
    return keep(p) ? [p] : [];
  });
}

/**
 * The exported lib functions that take a claim (a route that calls one takes it too): their names. Followed through
 * lib functions that call such a function, so a route two calls away from the claim is found.
 */
function claimingLibFunctions(): string[] {
  const fns = walk(path.join(SRC, "lib"), (p) => p.endsWith(".ts")).flatMap((f) => {
    const src = readFileSync(f, "utf8");
    const at = [...src.matchAll(/export\s+async\s+function\s+(\w+)\s*\(/g)].map((m) => ({ name: m[1]!, at: m.index! }));
    // The body only, past the signature, so a function is not taken as calling itself.
    return at.map((fn, i) => ({ name: fn.name, body: src.slice(fn.at, at[i + 1]?.at ?? src.length).replace(/^[^{]*\{/, "") }));
  });
  // The claim helpers themselves are where a claim is made, not callers of one.
  const helpers = new Set(["withAiRunClaim", "claimAiRunStream", "claimRunPastAnswer", "claimServerRun"]);
  const names = new Set<string>();
  for (let grew = true; grew; ) {
    grew = false;
    const calls = names.size ? new RegExp(`\\b(?:${[...names].join("|")})\\(`) : null;
    for (const fn of fns) {
      if (helpers.has(fn.name) || names.has(fn.name)) continue;
      if (CLAIM_CALL.test(fn.body) || (calls !== null && calls.test(fn.body))) {
        names.add(fn.name);
        grew = true;
      }
    }
  }
  return [...names].sort();
}

/** Each exported handler of a route file, with whether its body takes a run claim. */
function handlers(file: string, libClaims: RegExp | null): Map<string, boolean> {
  const src = readFileSync(file, "utf8");
  const marks = [...src.matchAll(HANDLER)].map((m) => ({ method: (m[1] ?? m[2])!, at: m.index! }));
  return new Map(
    marks.map((m, i) => {
      const body = src.slice(m.at, marks[i + 1]?.at ?? src.length);
      return [m.method, CLAIM_CALL.test(body) || (libClaims !== null && libClaims.test(body))];
    }),
  );
}

describe("RUN_CLAIMS (review round 49)", () => {
  const libNames = claimingLibFunctions();
  const libClaims = libNames.length ? new RegExp(`\\b(?:${libNames.join("|")})\\(`) : null;

  it("finds the lib functions that take a claim for their route", () => {
    expect(libNames).toEqual(expect.arrayContaining(["personaPost", "researchPost", "writeResearchReport"]));
  });

  describe.each(Object.entries(W.RUN_CLAIMS))("%s", (route, entry) => {
    const [method, rel] = route.split(" ") as [string, string];
    const file = path.join(ROOT, rel, "route.ts");
    it(`takes a run claim exactly when the map says ${entry.claimed}`, () => {
      const h = handlers(file, libClaims);
      expect(h.has(method)).toBe(true);
      expect(h.get(method)).toBe(entry.claimed);
    });
    it(`has the maxDuration ${entry.maxS}`, () => {
      const m = /export const maxDuration = (\d+);/.exec(readFileSync(file, "utf8"));
      expect(m).not.toBeNull();
      expect(Number(m![1])).toBe(entry.maxS);
    });
  });

  it("lists every handler under src/app/api that takes a run claim", () => {
    const listed = new Set(Object.keys(W.RUN_CLAIMS));
    const missing: string[] = [];
    for (const f of walk(ROOT, (p) => p.endsWith(`${path.sep}route.ts`))) {
      const rel = path.relative(ROOT, path.dirname(f)).split(path.sep).join("/");
      for (const [method, claims] of handlers(f, libClaims)) if (claims && !listed.has(`${method} ${rel}`)) missing.push(`${method} ${rel}`);
    }
    expect(missing).toEqual([]);
  });

  // The routes review round 49 found taking no claim, now claimed.
  it.each(["POST coach/remote/[id]/debrief", "POST coach/remote/[id]/custom-brief", "POST coach/remote/[id]/topic-sections", "POST coach/sales-session/pitch-score", "PUT coach/sales-session/[id]/transcript-edit"] as const)(
    "%s is claimed",
    (route) => {
      expect(W.RUN_CLAIMS[route].claimed).toBe(true);
    },
  );
});
