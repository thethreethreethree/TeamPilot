/**
 * The time limit (each route's `export const maxDuration`, in seconds) of nine web AI runs whose answer is never saved
 * (sweep 2026-12-26). A screen holds a lost answer's button for this long plus the margin (usePaidRunHold), so each must
 * equal its route's; webRunWindows.drift.test.ts reads the route files. Here rather than in the screens because a
 * Next.js page file may export only its component.
 */
/** src/app/api/ai/briefing/stream/route.ts */
export const BRIEFING_RUN_MAX_S = 60;
/** src/app/api/ai/decision-dialogue/route.ts */
export const DECISION_DIALOGUE_MAX_S = 60;
/** src/app/api/care/agent/conversations/[id]/dissect/route.ts and …/summarize/route.ts */
export const CARE_TOOL_MAX_S = 60;
/** src/app/api/chat/summarize/route.ts */
export const CHAT_SUMMARIZE_MAX_S = 60;
/** src/app/api/diagnosis/outside-view/route.ts */
export const OUTSIDE_VIEW_MAX_S = 60;
/** src/app/api/diagnosis/ripple-trace/route.ts */
export const RIPPLE_TRACE_MAX_S = 60;
/** src/app/api/dissect/analyze/route.ts */
export const DISSECT_ANALYZE_MAX_S = 60;
/** src/app/api/schedule/timeoff/evaluate/route.ts */
export const TIMEOFF_EVALUATE_MAX_S = 60;
