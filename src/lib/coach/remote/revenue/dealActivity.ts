/**
 * A deal's activity by week (gap C-DEAL-06; Gong's dot timeline on the deal board). Calls (the deal's linked calls this
 * reader may open) and logged emails, messages and meetings (0438), counted per week over the last ACTIVITY_WEEKS weeks.
 * Week 0 is the 7 days up to now; older weeks follow. An item in the future or older than the window isn't counted.
 * Pure, so the bucketing is tested.
 */
export const ACTIVITY_WEEKS = 8;
export type WeekCounts = { calls: number; emails: number; meetings: number };
export type DealActivity = WeekCounts[]; // index 0 = this week … ACTIVITY_WEEKS-1 = oldest

const DAY = 86_400_000;
export const emptyWeeks = (): DealActivity => Array.from({ length: ACTIVITY_WEEKS }, () => ({ calls: 0, emails: 0, meetings: 0 }));

/** Which week (0 = the last 7 days) a moment falls in, or null outside the window. */
export function weekOf(at: string, now: number): number | null {
  const t = Date.parse(at);
  if (!Number.isFinite(t) || t > now) return null;
  const w = Math.floor((now - t) / (7 * DAY));
  return w < ACTIVITY_WEEKS ? w : null;
}

export type ActivityKind = "email_sent" | "email_received" | "message_sent" | "message_received" | "meeting_held";
const SLOT: Record<ActivityKind, keyof WeekCounts> = { email_sent: "emails", email_received: "emails", message_sent: "emails", message_received: "emails", meeting_held: "meetings" };

export function bucketActivity(
  dealIds: string[],
  calls: Array<{ prospectId: string; startedAt: string }>,
  logged: Array<{ prospectId: string; kind: ActivityKind; occurredAt: string }>,
  now: number,
): Record<string, DealActivity> {
  const out: Record<string, DealActivity> = {};
  const want = new Set(dealIds);
  const add = (pid: string, at: string, slot: keyof WeekCounts) => {
    if (!want.has(pid)) return;
    const w = weekOf(at, now);
    if (w === null) return;
    (out[pid] ??= emptyWeeks())[w]![slot] += 1;
  };
  for (const c of calls) add(c.prospectId, c.startedAt, "calls");
  for (const l of logged) if (SLOT[l.kind]) add(l.prospectId, l.occurredAt, SLOT[l.kind]);
  return out;
}

/** The words a week's cell says, for its title and screen readers. */
export function weekWords(w: WeekCounts, index: number): string {
  const when = index === 0 ? "This week" : index === 1 ? "Last week" : `${index} weeks ago`;
  const parts = [
    w.calls ? `${w.calls} call${w.calls === 1 ? "" : "s"}` : "",
    w.emails ? `${w.emails} email${w.emails === 1 ? "" : "s"} or message${w.emails === 1 ? "" : "s"}` : "",
    w.meetings ? `${w.meetings} meeting${w.meetings === 1 ? "" : "s"}` : "",
  ].filter(Boolean);
  return `${when}: ${parts.length ? parts.join(", ") : "nothing"}`;
}
