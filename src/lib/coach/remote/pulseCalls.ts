/**
 * Pulse, part 2 — recent calls with their highlights and next steps (Gong F30.7 "Business pulse": "New customer calls:
 * surfaces risks, highlights, and next steps from recent customer conversations").
 *
 * Built from what is already stored, never a new model call (A39): the call brief (0303, remote_call_briefs) is written
 * once per transcript version with every key point and next step tied to a transcript line that exists (callBrief.ts's
 * honesty guards). This module only picks each call's LATEST brief, joins the call's label, rep and deal, and caps the
 * lists. Pure, so every rule is tested.
 *
 * Visibility is not decided here: the route reads every table through the caller's own client, so the briefs' RLS
 * (the rep, or a Sales Coach manager over them in the tree; never a hidden call — 0303, 0341) is the one gate. A brief
 * whose call row the caller can't read is dropped rather than shown without its context.
 */
export const PULSE_CALL_DAYS = 7;
export const PULSE_CALL_LIMIT = 30;
export const PULSE_POINTS = 2;

export type BriefRow = { session_id: string; key_points: unknown; next_steps: unknown; transcript_version: number; created_at: string };
export type CallRow = { id: string; agent_id: string; client_label: string | null; started_at: string };
export type PulseCall = {
  sessionId: string;
  at: string;
  repName: string | null;
  callLabel: string | null;
  dealName: string | null;
  keyPoints: string[];
  nextSteps: string[];
};

const texts = (v: unknown): string[] =>
  (Array.isArray(v) ? v : [])
    .map((x) => (x && typeof x === "object" && typeof (x as { text?: unknown }).text === "string" ? (x as { text: string }).text.trim() : ""))
    .filter(Boolean)
    .slice(0, PULSE_POINTS);

/** Each call's newest brief (highest transcript version), newest call first, capped. */
export function pulseCalls(input: {
  briefs: BriefRow[];
  calls: CallRow[];
  names: Map<string, string | null>;
  deals: Map<string, string | null>;
}): PulseCall[] {
  const latest = new Map<string, BriefRow>();
  for (const b of input.briefs) {
    const cur = latest.get(b.session_id);
    if (!cur || Number(b.transcript_version) > Number(cur.transcript_version)) latest.set(b.session_id, b);
  }
  const callById = new Map(input.calls.map((c) => [String(c.id), c]));
  const out: PulseCall[] = [];
  for (const [sessionId, b] of latest) {
    const call = callById.get(sessionId);
    if (!call) continue; // the caller can't read the call itself: no brief without its context
    const keyPoints = texts(b.key_points);
    const nextSteps = texts(b.next_steps);
    if (!keyPoints.length && !nextSteps.length) continue; // an empty brief is a correct answer, but not news
    out.push({
      sessionId,
      at: call.started_at,
      repName: input.names.get(String(call.agent_id)) ?? null,
      callLabel: call.client_label?.trim() || null,
      dealName: input.deals.get(sessionId) ?? null,
      keyPoints,
      nextSteps,
    });
  }
  out.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
  return out.slice(0, PULSE_CALL_LIMIT);
}
