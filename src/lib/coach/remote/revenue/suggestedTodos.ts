import { dayAtOffset } from "@/lib/datetime/dayOf";
/**
 * Gong gap C-ENG-09 (founder picker 2026-12-12, Engage composer batch): suggested to-dos that expire — Gong's "No next
 * meeting" and "Follow up" cards in the to-do list, each one click to accept.
 *
 * Rules, not a model: each suggestion is read from deal facts the rep can check (the last call, a booked call, open
 * to-dos, a logged reply), so it costs no AI call and says why it is there. Each is tied to the call that raised it
 * (its key carries that call's day) and EXPIRES — after the window a suggestion is stale advice, and the deal's risk
 * warnings carry it from there. Accepting creates an ordinary deal to-do (the deal route's "todo" action), and then the
 * facts change: a booked call ends "book", an open to-do ends "follow up". Pure.
 */
export const BOOK_WINDOW_DAYS = 7; // a call this recent with nothing booked after it
export const FOLLOW_UP_WINDOW_DAYS = 3; // a call this recent with no to-do and no reply since

export type SuggestionKind = "book_meeting" | "follow_up";
export type Suggestion = { key: string; kind: SuggestionKind; prospectId: string; dealName: string | null; title: string; why: string; callDay: string; expires: string };

type Deal = {
  id: string; name: string | null; status: string; lastCallAt: string | null; nextCallDate: string | null;
  lastReplyAt?: string | null; openTodos: number;
};

const addDays = (day: string, n: number) => {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const short = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

/** The suggestions live on `today` (the rep's calendar day), soonest to expire first. */
export function suggestTodos(deals: Deal[], today: string, offsetMin = 0): Suggestion[] {
  const out: Suggestion[] = [];
  for (const d of deals) {
    if (d.status !== "open" || !d.lastCallAt) continue;
    // The rep's day of the call (their browser offset), the same calendar as `today`.
    const callDay = dayAtOffset(d.lastCallAt, offsetMin);
    if (callDay > today) continue;
    const who = d.name ?? "this deal";
    const booked = !!d.nextCallDate && d.nextCallDate >= today;
    const bookUntil = addDays(callDay, BOOK_WINDOW_DAYS);
    if (!booked && today <= bookUntil) {
      out.push({ key: `book_meeting:${d.id}:${callDay}`, kind: "book_meeting", prospectId: d.id, dealName: d.name, title: `Book the next meeting with ${who}`, why: `No meeting booked since the ${short(callDay)} call.`, callDay, expires: bookUntil });
    }
    const replied = !!d.lastReplyAt && d.lastReplyAt >= d.lastCallAt;
    const followUntil = addDays(callDay, FOLLOW_UP_WINDOW_DAYS);
    if (d.openTodos === 0 && !replied && today <= followUntil) {
      out.push({ key: `follow_up:${d.id}:${callDay}`, kind: "follow_up", prospectId: d.id, dealName: d.name, title: `Follow up on the ${short(callDay)} call with ${who}`, why: "No to-do on the deal and no reply logged since the call.", callDay, expires: followUntil });
    }
  }
  return out.sort((a, b) => a.expires.localeCompare(b.expires) || a.key.localeCompare(b.key));
}
