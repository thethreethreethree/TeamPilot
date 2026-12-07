/**
 * Pulse — what changed in your deals this week (Gong F30.7 "Business pulse feed", first part: the CRM changes).
 *
 * Gong's mobile feed shows leaders five kinds of update on their accounts: new calls (risks, next steps), CRM changes
 * (stage moves, won/lost, amount and close-date changes), weekly recaps, red-flag emails and objections. This is the
 * CRM-change part. It reads the website's own /api/coach/remote/prospects/changes with repId=team — which replays each
 * deal's append-only events (pipelineChanges.ts, the one authority for "what changed") over the deals the caller may
 * see: a manager's whole tree, a rep's own deals. Nothing is re-derived here; this only words and orders the answer.
 *
 * The words are the website's (RemotePipeline.tsx CHANGE_WORDS and its detail line), so the phone and Pipeline →
 * "What changed" say the same thing about the same deal.
 */
import { money, shortDate } from '@/lib/format';

export type PulseChange =
  | { kind: 'new' | 'won' | 'lost'; prospectId: string; at: string; amount: number | null; name: string | null }
  | { kind: 'stage'; prospectId: string; at: string; from: string | null; to: string | null; name: string | null }
  | { kind: 'amount'; prospectId: string; at: string; from: number | null; to: number | null; name: string | null }
  | { kind: 'close_slipped' | 'close_pulled_in'; prospectId: string; at: string; from: string; to: string; name: string | null };

export type PulseSummary = {
  new: number;
  newValue: number;
  won: number;
  wonValue: number;
  lost: number;
  lostValue: number;
  moved: number;
  slipped: number;
};

export type PulseData = { summary: PulseSummary; changes: PulseChange[] };

export const PULSE_DAYS = 7;

/** The last seven days up to now, as the route's ISO from/to. */
export function pulseWindow(now: Date = new Date()): { from: string; to: string } {
  return { from: new Date(now.getTime() - PULSE_DAYS * 86_400_000).toISOString(), to: now.toISOString() };
}

/** The route path for the window — the caller's tree ("team"; a rep's own deals when they manage no one). */
export function pulsePath(w: { from: string; to: string }): string {
  return `/api/coach/remote/prospects/changes?repId=team&from=${encodeURIComponent(w.from)}&to=${encodeURIComponent(w.to)}`;
}

const WORDS: Record<PulseChange['kind'], string> = {
  new: 'New deal',
  won: 'Won',
  lost: 'Lost',
  stage: 'Moved',
  amount: 'Amount',
  close_slipped: 'Close date pushed out',
  close_pulled_in: 'Close date pulled in',
};

const amt = (v: number | null) => (v === null ? 'none' : (money(v) ?? 'none'));

/** One change as a person reads it: the deal, what happened, and the before → after. */
export function changeLine(c: PulseChange): { deal: string; what: string; detail: string } {
  let detail: string;
  switch (c.kind) {
    case 'stage':
      detail = `${c.from ?? 'no stage'} → ${c.to ?? 'no stage'}`;
      break;
    case 'amount':
      detail = `${amt(c.from)} → ${amt(c.to)}`;
      break;
    case 'close_slipped':
    case 'close_pulled_in':
      detail = `${shortDate(c.from)} → ${shortDate(c.to)}`;
      break;
    default:
      detail = c.amount !== null ? amt(c.amount) : '';
  }
  return { deal: c.name?.trim() || 'A deal', what: WORDS[c.kind], detail };
}

/** Newest first; a copy, so the route's array is never reordered in place. */
export function newestFirst(changes: PulseChange[]): PulseChange[] {
  return [...changes].sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
}

/** The one-line headline — counts only, and only the ones that happened. */
export function pulseHeadline(s: PulseSummary): string {
  const parts: string[] = [];
  if (s.won) parts.push(`${s.won} won${s.wonValue ? ` (${money(s.wonValue)})` : ''}`);
  if (s.lost) parts.push(`${s.lost} lost`);
  if (s.new) parts.push(`${s.new} new`);
  if (s.moved) parts.push(`${s.moved} moved stage`);
  if (s.slipped) parts.push(`${s.slipped} close date${s.slipped === 1 ? '' : 's'} pushed out`);
  return parts.length
    ? `${parts.join(' · ')} in the last ${PULSE_DAYS} days.`
    : `No deal changes in the last ${PULSE_DAYS} days.`;
}

/**
 * Pulse, part 2 — the last week's calls with their highlights and next steps (Gong F30.7 "new customer calls"). The
 * website's /api/coach/remote/pulse/calls picks each call's latest stored brief under the briefs' own RLS (the rep, or a
 * manager over them; never a hidden call); this only words the card.
 */
export type PulseCall = {
  sessionId: string;
  at: string;
  repName: string | null;
  callLabel: string | null;
  dealName: string | null;
  keyPoints: string[];
  nextSteps: string[];
  /** From the objection tracker: each type once, unhandled first. Empty may mean "not read yet", so say nothing then. */
  objections?: { label: string; handled: boolean }[];
};

export const PULSE_CALLS_PATH = '/api/coach/remote/pulse/calls';

/** The card's title and its who/when line: the deal or call name, then the rep and the date. */
export function callTitle(c: PulseCall): { title: string; byline: string } {
  const title = c.dealName?.trim() || c.callLabel?.trim() || 'A call';
  const who = c.repName?.trim();
  return { title, byline: who ? `${who} · ${shortDate(c.at)}` : shortDate(c.at) };
}

/** Whether a reply is the list the route promises; anything else is a failure, never "no calls". */
export function isCallsReply(d: unknown): d is { calls: PulseCall[] } {
  return !!d && typeof d === 'object' && Array.isArray((d as { calls?: unknown }).calls);
}

/** The card's objection line, or null when there are none to show (never "no objections": the call may be unread). */
export function objectionLine(c: PulseCall): { text: string; unhandled: number } | null {
  const list = Array.isArray(c.objections) ? c.objections : [];
  if (!list.length) return null;
  const unhandled = list.filter((o) => !o.handled).length;
  return { text: list.map((o) => (o.handled ? `${o.label} (handled)` : o.label)).join(' · '), unhandled };
}

/**
 * Pulse, part 3 — this week's account recaps (Gong F30.7 weekly recaps). The website's /api/coach/remote/pulse/accounts
 * returns each account's newest stored brief from the last week that the reader may see (the account panel's own
 * verdict: no hidden call, every call theirs to open); this only words the card. No AI is asked anything new.
 */
export type PulseAccount = {
  accountId: string;
  name: string | null;
  at: string;
  standing: string | null;
  risks: string[];
  nextSteps: string[];
};

export const PULSE_ACCOUNTS_PATH = '/api/coach/remote/pulse/accounts';

/** Whether a reply is the list the route promises; anything else is a failure, never "no recaps". */
export function isAccountsReply(d: unknown): d is { accounts: PulseAccount[] } {
  return !!d && typeof d === 'object' && Array.isArray((d as { accounts?: unknown }).accounts);
}

/** The card's title and when the recap was written. */
export function accountTitle(a: PulseAccount): { title: string; byline: string } {
  return { title: a.name?.trim() || 'An account', byline: `Recap of its latest calls · ${shortDate(a.at)}` };
}
