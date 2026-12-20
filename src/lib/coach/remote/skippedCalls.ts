/**
 * Skipped and failed calls (RSS Phase 15a; Gong F5.9 "skip codes"). Pure.
 *
 * session_failures (0275) holds the reason a phone/video call wasn't processed. A call can fail and later be scored
 * (a retry worked), so whether it still counts is decided by the one stage rule the call page uses (remoteStage): a
 * scored call, or one still live, is not on the list. The latest reason per call is the one shown.
 */
import { remoteStage, type StageFacts } from "./session/stage";
import { FAILURE_LABEL, NOT_SCORED_REASONS, type SessionFailureCode } from "./session/state";

export type FailureRow = { id: number; session_id: string; reason_code: string; created_at: string };
export type SessionRow = { id: string; agent_id: string; started_at: string; client_label: string | null; status: string; rubric_scored?: boolean | null };

export type SkippedCall = { sessionId: string; repId: string; startedAt: string; label: string | null; code: SessionFailureCode; reason: string; kind: "failed" | "not_scored"; at: string };

/** `coached`: the no-rubric calls whose coaching is stored, each with when it was last stored (ISO); for them that, not
 *  a score, clears a failure recorded before it. A failure after the coaching still lists the call. */
export function skippedCalls(failures: FailureRow[], sessions: SessionRow[], scored: Set<string>, coached: Map<string, string> = new Map()): { calls: SkippedCall[]; byReason: Array<{ code: SessionFailureCode; reason: string; kind: "failed" | "not_scored"; count: number }> } {
  const latest = new Map<string, FailureRow>();
  for (const f of failures) {
    if (!(f.reason_code in FAILURE_LABEL)) continue;
    const had = latest.get(f.session_id);
    if (!had || f.created_at > had.created_at || (f.created_at === had.created_at && f.id > had.id)) latest.set(f.session_id, f);
  }
  const byId = new Map(sessions.map((s) => [s.id, s]));
  const calls: SkippedCall[] = [];
  for (const [sid, f] of latest) {
    const s = byId.get(sid);
    if (!s) continue; // not a call this reader may see
    const code = f.reason_code as SessionFailureCode;
    const stage = remoteStage({ status: s.status as StageFacts["status"], hasAudio: true, segmentCount: 1, hasAnalysis: true, scored: scored.has(sid), failure: code, rubricScored: s.rubric_scored !== false, coached: coached.has(sid), failureAt: f.created_at, coachedAt: coached.get(sid) ?? null });
    // Only a stage that still carries the failure: a coached no-rubric call reads "not scored" with none.
    if ((stage.state !== "failed" && stage.state !== "not_scored") || !stage.failure) continue;
    const kind: "failed" | "not_scored" = stage.state;
    calls.push({ sessionId: sid, repId: s.agent_id, startedAt: s.started_at, label: s.client_label, code, reason: FAILURE_LABEL[code], kind, at: f.created_at });
  }
  calls.sort((a, b) => b.startedAt.localeCompare(a.startedAt) || a.sessionId.localeCompare(b.sessionId));
  const counts = new Map<SessionFailureCode, number>();
  for (const c of calls) counts.set(c.code, (counts.get(c.code) ?? 0) + 1);
  const byReason = [...counts]
    .map(([code, count]) => ({ code, reason: FAILURE_LABEL[code], kind: (NOT_SCORED_REASONS as readonly string[]).includes(code) ? ("not_scored" as const) : ("failed" as const), count }))
    .sort((a, b) => b.count - a.count || (a.code < b.code ? -1 : a.code > b.code ? 1 : 0));
  return { calls, byReason };
}
