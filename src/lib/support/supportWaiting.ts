/**
 * What counts as waiting on EloState support, and which support answers a sender has not opened yet (C-COM-14
 * notifications, 2026-12-26; in-app only, per D10). One definition, read by the inbox page, the inbox count route and
 * both sidebar counts, so the count and the list never disagree (CLAUDE.md §2.2).
 */

export type InboxWaitRow = { status: string | null; answered_at?: string | null; last_reply_at?: string | null };

/**
 * Whether time a is later than time b to the microsecond, as Postgres compares them in 0604's order (cross-exam round
 * 52): Date.parse stops at the millisecond, so within one millisecond the digits after it decide.
 */
export function laterThan(a: string, b: string): boolean {
  const ma = Date.parse(a);
  const mb = Date.parse(b);
  if (!Number.isFinite(ma) || !Number.isFinite(mb)) return false;
  if (ma !== mb) return ma > mb;
  const micro = (t: string) => Number((/T[^.]*\.(\d+)/.exec(t)?.[1] ?? "").slice(3, 6).padEnd(3, "0"));
  return micro(a) > micro(b);
}

/** "new": support has not answered at all. "replied": the sender wrote again after support's last answer. */
export function supportWaiting(r: InboxWaitRow): "new" | "replied" | null {
  if (!r.answered_at) return r.status === null ? "new" : null;
  if (r.last_reply_at && laterThan(r.last_reply_at, r.answered_at)) return "replied";
  return null;
}

export function supportWaitingCount(rows: InboxWaitRow[]): number {
  return rows.filter((r) => supportWaiting(r) !== null).length;
}

/** The latest support answer on each report the caller sent. */
export type SupportAnswer = { feedbackId: string; at: string };

const SEEN_KEY = "elostate.supportSeen.v1";
/** Fired on the window when a thread is opened, so the sidebar count updates without leaving the page. */
export const SUPPORT_SEEN_EVENT = "elostate:support-seen";

type Seen = Record<string, string>;

function readSeen(): Seen {
  try {
    const v = JSON.parse(window.localStorage.getItem(SEEN_KEY) ?? "{}") as unknown;
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Seen) : {};
  } catch {
    return {};
  }
}

/** How many reports have a support answer newer than the last time their thread was opened here. */
export function unseenAnswers(answers: SupportAnswer[], seen: Seen = readSeen()): number {
  return answers.filter((a) => {
    const at = seen[a.feedbackId];
    return !at || Date.parse(a.at) > Date.parse(at);
  }).length;
}

/** Whether this report's latest support answer is newer than the last time its thread was opened here. */
export function answerUnseen(feedbackId: string, at: string, seen: Seen = readSeen()): boolean {
  return unseenAnswers([{ feedbackId, at }], seen) > 0;
}

/** The latest support answer in a thread (oldest first), or null when support has not answered. */
export function latestAnswerAt(events: Array<{ bySupport: boolean; at: string }> | null | undefined): string | null {
  return events?.filter((e) => e.bySupport).at(-1)?.at ?? null;
}

/** Record that a report's thread was shown with this latest support answer. Storage refused: the count stays. */
export function markAnswerSeen(feedbackId: string, at: string): void {
  try {
    const seen = readSeen();
    if (seen[feedbackId] && Date.parse(seen[feedbackId]!) >= Date.parse(at)) return;
    seen[feedbackId] = at;
    window.localStorage.setItem(SEEN_KEY, JSON.stringify(seen));
    window.dispatchEvent(new Event(SUPPORT_SEEN_EVENT));
  } catch {
    /* private mode or full storage: the count keeps showing, never hides an answer */
  }
}
