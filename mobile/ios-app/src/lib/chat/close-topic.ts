/**
 * Who may close a chat topic, and what a close summary has to contain.
 *
 * THE DATABASE DECIDES. The `close_topic` function accepts a per-topic admin, or a person whose company role is in
 * `admin_roles()` — CEO, CFO, COO and admin (migration 0265; close_topic uses it since 0291, and refuses removed people
 * since 0292). The button here shows for exactly those people, so it is never a control that fails when pressed.
 *
 * Corrected 2026-12-07: this file used to say the database accepted CEO and COO only and that the website was wrong to
 * show Close to a CFO or an admin. That was true before 0291; after it, the phone was the one hiding a working button.
 * A drift test on the website side (src/lib/__tests__/mobileRoleMirrors.test.ts) now reads admin_roles() and the latest
 * close_topic from the migrations and fails if this list stops matching them.
 *
 * THE 20-CHARACTER MINIMUM is carried over exactly, and it is not padding for
 * its own sake — the web's own note says the summary is "the load-bearing claim
 * the team measures the outcome against", and a topic closed with "done" leaves
 * a hole where the reason should be.
 */

/** The values `chat_participants.role` allows. */
export type TopicRole = 'admin' | 'member' | 'observer';

/** Exactly what the close_topic function accepts at company level: admin_roles() (0265, used by close_topic since 0291). */
export const COMPANY_ROLES_THAT_MAY_CLOSE = ['CEO', 'CFO', 'COO', 'admin'] as const;

export const MIN_SUMMARY = 20;

export function canCloseTopic(who: {
  /** This person's role IN this topic, or null when they are not in it. */
  topicRole: TopicRole | null;
  /** `profiles.role`, or null when it could not be read. */
  companyRole: string | null;
}): boolean {
  if (who.topicRole === 'admin') return true;
  return (
    who.companyRole !== null &&
    (COMPANY_ROLES_THAT_MAY_CLOSE as readonly string[]).includes(who.companyRole)
  );
}

/**
 * Why this summary cannot be submitted yet, or null when it can.
 *
 * Returns the REASON rather than a boolean so the screen can say it. A disabled
 * button with no explanation is the same dead end as a failing one.
 */
export function closeSummaryProblem(summary: string): string | null {
  const n = summary.trim().length;
  if (n === 0) return 'Write what was decided before closing this topic.';
  if (n < MIN_SUMMARY) {
    const left = MIN_SUMMARY - n;
    return `A few more words — ${left} more character${left === 1 ? '' : 's'}. This is what your team reads later to remember why.`;
  }
  return null;
}

/** Live counter under the field, matching the web's "n / 20+ chars". */
export function summaryCount(summary: string): { count: number; enough: boolean } {
  const count = summary.trim().length;
  return { count, enough: count >= MIN_SUMMARY };
}
