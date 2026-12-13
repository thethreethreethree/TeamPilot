import type { EnrolAction, Step } from "./flows";

/**
 * Emails that worked (Gong gap C-ENG-48 "suggests text snippets for outreach based on historical deal wins"): the
 * team's own flow emails, ranked by what followed them — never a generic template. THE RULE, stated so it can be checked:
 *   · an email step was sent to an enrolment when that step was done (complete_step at its index);
 *   · it was replied to when the same enrolment logged a reply at or after the send;
 *   · it went on to a win when the enrolment's deal is won now (whatever else happened — the email is one of many
 *     touches, and the panel says so);
 *   · only steps sent MIN_SENT or more times are ranked, by won share, then reply share, then sends — a step sent twice
 *     that won once is luck, not a pattern.
 * The text shown is the step's own subject and body as the flow has it now. Pure.
 */
export const MIN_SENT = 10;
export const TOP = 5;
export type WinningEmail = { flowId: string; flowName: string; stepIndex: number; title: string; body: string; sent: number; replied: number; won: number };

export function winningEmails(
  flows: Array<{ id: string; name: string; steps: Step[] }>,
  enrolments: Array<{ id: string; flowId: string; prospectId: string }>,
  acts: Array<{ enrolmentId: string; stepIndex: number; action: EnrolAction; at: string }>,
  won: Set<string>,
): { emails: WinningEmail[]; considered: number } {
  const flowOf = new Map(flows.map((f) => [f.id, f]));
  const en = new Map(enrolments.map((e) => [e.id, e]));
  const replies = new Map<string, number[]>();
  for (const a of acts) if (a.action === "replied") replies.set(a.enrolmentId, [...(replies.get(a.enrolmentId) ?? []), Date.parse(a.at)]);
  const rows = new Map<string, WinningEmail & { seen: Set<string> }>();
  for (const a of acts) {
    if (a.action !== "complete_step") continue;
    const e = en.get(a.enrolmentId);
    const f = e ? flowOf.get(e.flowId) : undefined;
    const step = f?.steps[a.stepIndex];
    if (!e || !f || !step || step.kind !== "email") continue;
    const key = `${f.id}:${a.stepIndex}`;
    const row = rows.get(key) ?? rows.set(key, { flowId: f.id, flowName: f.name, stepIndex: a.stepIndex, title: step.title, body: step.body ?? "", sent: 0, replied: 0, won: 0, seen: new Set() }).get(key)!;
    if (row.seen.has(e.id)) continue; // one send per enrolment and step
    row.seen.add(e.id);
    row.sent += 1;
    const at = Date.parse(a.at);
    if ((replies.get(e.id) ?? []).some((r) => r >= at)) row.replied += 1;
    if (won.has(e.prospectId)) row.won += 1;
  }
  const all = [...rows.values()].map(({ seen: _seen, ...r }) => r);
  const emails = all
    .filter((r) => r.sent >= MIN_SENT && (r.won > 0 || r.replied > 0))
    .sort((a, b) => b.won / b.sent - a.won / a.sent || b.replied / b.sent - a.replied / a.sent || b.sent - a.sent || a.flowName.localeCompare(b.flowName) || a.stepIndex - b.stepIndex)
    .slice(0, TOP);
  return { emails, considered: all.length };
}
