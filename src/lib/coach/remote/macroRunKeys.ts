/**
 * Run-claim keys for a call's paid Macro Mode runs (sweep 2026-12-26). Ids and numbers only, never words, so every key
 * stays well inside once_claims' 200-character limit (0567); a longer key would make every press answer 503.
 *
 *   call_brief:<call>                 the call brief, one run per call at a time, whoever starts it (a press or the
 *                                     post-call generation).
 *   followup:<call>:<email|text>      a follow-up draft, one run per call and channel at a time.
 *   trim:<call>:<startMs>:<endMs>     one trim of the same section at a time (each one pays for a full regeneration).
 *   objections_recent:<company>       Read recent calls, one run per company at a time.
 *   objection_read:<call>:<version>   one objection read of a call's transcript version at a time, whoever starts it.
 */
export const callBriefRunKey = (sessionId: string) => `call_brief:${sessionId}`;
export const followupRunKey = (sessionId: string, channel: "email" | "text") => `followup:${sessionId}:${channel}`;
export const trimRunKey = (sessionId: string, startMs: number, endMs: number) => `trim:${sessionId}:${startMs}:${endMs}`;
export const objectionsRecentRunKey = (companyId: string) => `objections_recent:${companyId}`;
export const objectionReadRunKey = (sessionId: string, version: number) => `objection_read:${sessionId}:${version}`;
export const followThroughRunKey = (sessionId: string, version: number) => `follow_through:${sessionId}:${version}`;
