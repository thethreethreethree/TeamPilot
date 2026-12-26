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
/** src/app/api/coach/sales-session/coaching-material/route.ts (Training's guide; review round 48) */
export const MATERIAL_MAX_S = 60;
/** src/app/api/coach/sales-session/practice-scenario/from-pitch/route.ts (a practice rebuilt from a pitch) */
export const FROM_PITCH_MAX_S = 60;
/** src/app/api/coach/sales-session/[id]/summary-scores/route.ts (a call's scores) */
export const SCORES_MAX_S = 60;
/** src/app/api/chat/topic-decisions/[id]/respond/route.ts */
export const RESPOND_MAX_S = 60;
