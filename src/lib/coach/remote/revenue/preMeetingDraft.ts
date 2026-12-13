/**
 * The pre-meeting email (Gong gap C-AI-47, Gong Assist's auto-drafted pre-meeting email): before the deal's next booked
 * call, a short note to the customer that confirms the time and proposes an agenda from what was said on the calls.
 * Pure: when the meeting is, whether it is still ahead, and the question for the coach. Nothing is sent (§3.3).
 */
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** The booked call as words ("Tuesday 16 December at 14:00"), read as the calendar date it was saved as. */
export function meetingWhen(date: string, time: string | null): string {
  const [y, m, d] = date.split("-").map(Number);
  const at = new Date(Date.UTC(y!, (m ?? 1) - 1, d ?? 1));
  const day = `${DAYS[at.getUTCDay()]} ${at.getUTCDate()} ${MONTHS[at.getUTCMonth()]}`;
  return time ? `${day} at ${time.slice(0, 5)}` : day;
}

/** A booked call today or later (dates compared as YYYY-MM-DD). */
export const isUpcoming = (nextCallDate: string | null, today: string): boolean => !!nextCallDate && nextCallDate >= today;

export function preMeetingQuestion(p: { contactName: string | null; when: string }): string {
  const to = p.contactName ? p.contactName : "the customer";
  return [
    `Write a short email to send before our next call, which is booked for ${p.when}.`,
    `You are writing AS the rep (the person who sends and signs it) TO ${to}, the customer on these calls — never to the rep.`,
    `Confirm the time in one line. Then propose an agenda of two or three points taken from these calls: what the customer said they wanted to cover, questions left open, and the step we agreed to take next.`,
    `If the calls say someone else on their side should be part of the decision, ask whether they will join; otherwise do not invent attendees.`,
    `Never invent a price, discount, date, name, result or promise. Never mention scores or this tool.`,
    `Add no link.`,
    `Under 120 words. Reply with the email text only — no subject line, no notes to me. Cite the lines you used as usual.`,
  ].join("\n");
}
