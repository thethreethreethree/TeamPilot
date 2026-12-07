/**
 * Pulse, part 2 — recent calls with their highlights and next steps (Gong F30.7 "Business pulse": "New customer calls:
 * surfaces risks, highlights, and next steps from recent customer conversations").
 *
 * Built from what is already stored, never a new model call (writing a brief costs one, and that stays a deliberate choice on the website): the call brief (0303, remote_call_briefs) is written
 * once per transcript version with every key point and next step tied to a transcript line that exists (callBrief.ts's
 * honesty guards). This module only picks each call's LATEST brief, joins the call's label, rep and deal, and caps the
 * lists. Pure, so every rule is tested.
 *
 * Visibility is not decided here: the route reads every table through the caller's own client, so the briefs' RLS
 * (the rep, or a Sales Coach manager over them in the tree; never a hidden call — 0303, 0341) is the one gate. A brief
 * whose call row the caller can't read is dropped rather than shown without its context.
 *
 * Objections (Gong's feed "objections"): the objection tracker's stored rows (0421 — a type and handled yes/no per
 * objection, no customer words), worded with the tracker's own labels. Per call only its latest read version counts;
 * each type once, "handled" only when every time it came up was handled; unhandled first. A call with no rows shows no
 * objection line at all — it may simply not have been read, so the card never claims "no objections".
 */
import { OBJECTION_LABEL, OBJECTION_TYPES, type ObjectionType } from "./objections";

export const PULSE_CALL_DAYS = 7;
export const PULSE_CALL_LIMIT = 30;
export const PULSE_POINTS = 2;

export type BriefRow = { session_id: string; key_points: unknown; next_steps: unknown; transcript_version: number; created_at: string };
export type CallRow = { id: string; agent_id: string; client_label: string | null; started_at: string };
export type ObjectionRowLite = { session_id: string; transcript_version: number; category: string; handled: boolean };
export type PulseObjection = { label: string; handled: boolean };
export type PulseCall = {
  sessionId: string;
  at: string;
  repName: string | null;
  callLabel: string | null;
  dealName: string | null;
  keyPoints: string[];
  nextSteps: string[];
  objections: PulseObjection[];
};

const texts = (v: unknown): string[] =>
  (Array.isArray(v) ? v : [])
    .map((x) => (x && typeof x === "object" && typeof (x as { text?: unknown }).text === "string" ? (x as { text: string }).text.trim() : ""))
    .filter(Boolean)
    .slice(0, PULSE_POINTS);

const labelOf = (c: string) => OBJECTION_LABEL[(OBJECTION_TYPES as readonly string[]).includes(c) ? (c as ObjectionType) : "other"];

/** Each call's objections from its latest read version: one entry per type, unhandled first. */
export function callObjections(rows: ObjectionRowLite[]): Map<string, PulseObjection[]> {
  const top = new Map<string, number>();
  for (const r of rows) top.set(r.session_id, Math.max(top.get(r.session_id) ?? 0, Number(r.transcript_version)));
  const byCall = new Map<string, Map<string, boolean>>();
  for (const r of rows) {
    if (Number(r.transcript_version) !== top.get(r.session_id)) continue;
    const types = byCall.get(r.session_id) ?? new Map<string, boolean>();
    const label = labelOf(r.category);
    types.set(label, (types.get(label) ?? true) && r.handled === true);
    byCall.set(r.session_id, types);
  }
  const out = new Map<string, PulseObjection[]>();
  for (const [sid, types] of byCall) {
    out.set(sid, [...types].map(([label, handled]) => ({ label, handled })).sort((a, b) => Number(a.handled) - Number(b.handled) || a.label.localeCompare(b.label)));
  }
  return out;
}

/** Each call's newest brief (highest transcript version), newest call first, capped. */
export function pulseCalls(input: {
  briefs: BriefRow[];
  calls: CallRow[];
  names: Map<string, string | null>;
  deals: Map<string, string | null>;
  objections?: ObjectionRowLite[];
}): PulseCall[] {
  const objectionsOf = callObjections(input.objections ?? []);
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
      objections: objectionsOf.get(sessionId) ?? [],
    });
  }
  out.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
  return out.slice(0, PULSE_CALL_LIMIT);
}
