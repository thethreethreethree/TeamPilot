/**
 * Pulse, part 3 — this week's account recaps (Gong F30.7 "Business pulse": weekly recaps on the accounts a leader
 * cares about). Built only from stored account briefs (0409): each one read an account's newest calls and every point
 * cites a transcript line, so nothing here asks the AI anything new (writing a brief costs an AI call, a deliberate choice on the website). A brief is written once per set of calls, so
 * one written this week means the account's calls were read this week.
 *
 * This module picks each account's NEWEST brief in the window and words the card; whether the reader may see it is
 * decided elsewhere (account_briefs' RLS, then briefAccess.ts's verdict), and only the verdict is consumed here (§2.2):
 * if the newest brief isn't theirs, the account is left out — never an older brief in its place, matching the account
 * panel. Pure, so every rule is tested.
 */
import { basisSessions } from "./revenue/accountBrief";

export const PULSE_ACCOUNT_DAYS = 7;
export const PULSE_ACCOUNT_LIMIT = 20;
export const PULSE_ACCOUNT_POINTS = 2;

export type AccountBriefRow = { id: number; account_id: string; basis: string; brief: unknown; created_at: string };
export type PulseAccount = { accountId: string; name: string | null; at: string; standing: string | null; risks: string[]; nextSteps: string[] };

/** Each account's newest brief (highest id), newest first. */
export function newestPerAccount(rows: AccountBriefRow[]): AccountBriefRow[] {
  const top = new Map<string, AccountBriefRow>();
  for (const r of rows) {
    const cur = top.get(String(r.account_id));
    if (!cur || Number(r.id) > Number(cur.id)) top.set(String(r.account_id), r);
  }
  return [...top.values()].sort((a, b) => Number(b.id) - Number(a.id));
}

/** The calls each brief read — the input to the visibility verdict. */
export const briefBases = (rows: AccountBriefRow[]): string[][] => rows.map((r) => basisSessions(String(r.basis)));

const texts = (v: unknown): string[] =>
  (Array.isArray(v) ? v : [])
    .map((x) => (x && typeof x === "object" && typeof (x as { text?: unknown }).text === "string" ? (x as { text: string }).text.trim() : ""))
    .filter(Boolean)
    .slice(0, PULSE_ACCOUNT_POINTS);

/** The cards: only briefs whose verdict is true, only ones with something to say, capped. */
export function pulseAccounts(rows: AccountBriefRow[], verdicts: boolean[], names: Map<string, string | null>): PulseAccount[] {
  const out: PulseAccount[] = [];
  rows.forEach((r, i) => {
    if (verdicts[i] !== true) return;
    const b = (r.brief && typeof r.brief === "object" ? r.brief : {}) as { standing?: unknown; risks?: unknown; next?: unknown };
    const standing = typeof b.standing === "string" && b.standing.trim() ? b.standing.trim() : null;
    const risks = texts(b.risks);
    const nextSteps = texts(b.next);
    if (!standing && !risks.length && !nextSteps.length) return; // "the calls don't show enough" is a correct answer, but not news
    out.push({ accountId: String(r.account_id), name: names.get(String(r.account_id))?.trim() || null, at: r.created_at, standing, risks, nextSteps });
  });
  return out.slice(0, PULSE_ACCOUNT_LIMIT);
}
