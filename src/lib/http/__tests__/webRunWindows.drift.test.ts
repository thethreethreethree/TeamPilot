import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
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
