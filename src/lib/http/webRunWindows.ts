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

/**
 * Whether each paid web route takes a run claim, keyed "METHOD path" (the path under src/app/api), with its maxDuration
 * in seconds (review round 49, CLAUDE.md §2.2). A screen passes `claimed` to markLost / markStreamCutOff from here
 * rather than restating it: a 504 on a claimed route is held until the claim goes stale, on an unclaimed one only for
 * its maxDuration plus the margin. webRunWindows.drift.test.ts reads every listed handler and fails when it takes a claim
 * (withAiRunClaim, claimAiRunStream, claimRunPastAnswer, or a lib function that calls one) and the entry says it does
 * not, or the reverse, and when a route under src/app/api takes a claim and is not listed. A claimed handler may still
 * run some paths unclaimed (the trim route's restore): a screen on such a path says so beside its flag.
 */
export const RUN_CLAIMS = {
  "POST ai/briefing/stream": { claimed: true, maxS: 60 },
  "POST ai/decision-dialogue": { claimed: true, maxS: 60 },
  "POST brain/learn": { claimed: true, maxS: 60 },
  "POST care/agent/conversations/[id]/dissect": { claimed: true, maxS: 60 },
  "POST care/agent/conversations/[id]/summarize": { claimed: true, maxS: 60 },
  "POST care/extension/coach": { claimed: true, maxS: 60 },
  "POST care/extension/dissect": { claimed: true, maxS: 60 },
  "POST care/extension/spawn": { claimed: true, maxS: 60 },
  "POST care/extension/summarize": { claimed: true, maxS: 60 },
  "POST chat/summarize": { claimed: true, maxS: 60 },
  "POST chat/topic-decisions/[id]/respond": { claimed: true, maxS: 60 },
  "POST coach/extension/dissect": { claimed: true, maxS: 60 },
  "POST coach/meeting-session/[id]/dissect": { claimed: true, maxS: 300 },
  "POST coach/remote/[id]/brief": { claimed: true, maxS: 60 },
  "POST coach/remote/[id]/custom-brief": { claimed: true, maxS: 60 },
  "POST coach/remote/[id]/debrief": { claimed: true, maxS: 60 },
  "POST coach/remote/[id]/followup": { claimed: true, maxS: 60 },
  "POST coach/remote/[id]/topic-sections": { claimed: true, maxS: 60 },
  "POST coach/remote/[id]/trim": { claimed: true, maxS: 300 },
  "POST coach/remote/accounts/[aid]/brief": { claimed: true, maxS: 90 },
  "POST coach/remote/accounts/[aid]/research": { claimed: true, maxS: 120 },
  "POST coach/remote/agents/draft": { claimed: true, maxS: 60 },
  "POST coach/remote/ask": { claimed: true, maxS: 120 },
  "POST coach/remote/ask-accounts": { claimed: true, maxS: 60 },
  "POST coach/remote/ask-pipeline": { claimed: true, maxS: 60 },
  "POST coach/remote/brief-templates/preview": { claimed: true, maxS: 60 },
  "POST coach/remote/contacts/[cid]/brief": { claimed: true, maxS: 90 },
  "POST coach/remote/contacts/[cid]/research": { claimed: true, maxS: 90 },
  "POST coach/remote/courses/draft": { claimed: true, maxS: 90 },
  "POST coach/remote/engage/draft": { claimed: true, maxS: 60 },
  "POST coach/remote/engage/flows/draft": { claimed: true, maxS: 60 },
  "POST coach/remote/engage/rephrase": { claimed: true, maxS: 60 },
  "POST coach/remote/market/battlecard": { claimed: true, maxS: 60 },
  "POST coach/remote/market/topic-groups/suggest": { claimed: true, maxS: 60 },
  "POST coach/remote/objections": { claimed: true, maxS: 300 },
  "POST coach/remote/on-demand-agents": { claimed: true, maxS: 60 },
  // A deal is saved at once; its agents go after the answer, once per agent and deal.
  "POST coach/remote/prospects": { claimed: false, maxS: 90 },
  "POST coach/remote/prospects/[pid]/ai-fields": { claimed: true, maxS: 90 },
  "POST coach/remote/prospects/[pid]/brief": { claimed: true, maxS: 90 },
  "POST coach/remote/prospects/[pid]/detractors": { claimed: true, maxS: 60 },
  "POST coach/remote/playbooks/draft": { claimed: true, maxS: 120 },
  "POST coach/remote/prospects/[pid]/playbook": { claimed: true, maxS: 90 },
  "POST coach/remote/prospects/[pid]/pre-meeting-draft": { claimed: true, maxS: 60 },
  "POST coach/remote/prospects/[pid]/renewal-draft": { claimed: true, maxS: 60 },
  "POST coach/remote/prospects/[pid]/rescue-draft": { claimed: true, maxS: 60 },
  "POST coach/remote/prospects/[pid]/research": { claimed: true, maxS: 120 },
  "POST coach/remote/scenarios/draft": { claimed: true, maxS: 60 },
  "POST coach/sales-session/[id]/after-pitch": { claimed: true, maxS: 300 },
  "POST coach/sales-session/[id]/ask-coach": { claimed: true, maxS: 60 },
  "POST coach/sales-session/[id]/prep": { claimed: true, maxS: 60 },
  "POST coach/sales-session/[id]/prep-qa": { claimed: true, maxS: 60 },
  "POST coach/sales-session/[id]/summarize": { claimed: true, maxS: 60 },
  "POST coach/sales-session/[id]/summary-scores": { claimed: true, maxS: 60 },
  "PUT coach/sales-session/[id]/transcript-edit": { claimed: true, maxS: 300 },
  "POST coach/sales-session/[id]/why": { claimed: true, maxS: 60 },
  "POST coach/sales-session/coaching-material": { claimed: true, maxS: 60 },
  "POST coach/sales-session/dissect": { claimed: true, maxS: 60 },
  // A comment is saved at once; the agents a #tag runs go after the answer, once per agent and comment.
  "POST coach/sales-session/pitch-recordings/comment": { claimed: false, maxS: 60 },
  // A reply runs no AI.
  "POST coach/sales-session/pitch-recordings/reply": { claimed: false, maxS: 60 },
  "POST coach/sales-session/pitch-score": { claimed: true, maxS: 60 },
  "POST coach/sales-session/practice-scenario": { claimed: true, maxS: 60 },
  "POST coach/sales-session/practice-scenario/from-pitch": { claimed: true, maxS: 60 },
  "POST coach/sales-session/review": { claimed: true, maxS: 300 },
  "POST coach/sales-session/team-training-brief": { claimed: true, maxS: 300 },
  "POST coach/sales-session/why-patterns": { claimed: true, maxS: 60 },
  "POST diagnosis/outside-view": { claimed: true, maxS: 60 },
  "POST diagnosis/ripple-trace": { claimed: true, maxS: 60 },
  "POST dissect/analyze": { claimed: true, maxS: 60 },
  // An event append runs no AI.
  "POST schedule/events": { claimed: false, maxS: 30 },
  "POST schedule/timeoff/evaluate": { claimed: true, maxS: 60 },
  "POST schedule/upload/propose": { claimed: true, maxS: 60 },
  "POST tasks/spawn": { claimed: true, maxS: 60 },
} as const satisfies Record<string, { claimed: boolean; maxS: number }>;
export type RunClaimRoute = keyof typeof RUN_CLAIMS;
