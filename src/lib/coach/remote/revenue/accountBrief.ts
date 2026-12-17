/**
 * The account brief (revenue Phase 12a, 0409; Gong F13.4 account briefs, F21.2 the account panel). One read of an
 * account's latest calls across its deals: where the account stands, what it cares about, the risks it raised, the
 * next steps — each point resting on transcript lines (the deal brief's rule and parser: a point with no cited line is
 * dropped, an empty brief says the calls don't show enough). Stored once per basis, stale when a call changes.
 *
 * ACCOUNT HEALTH (Gong gap C-ACCT-06, founder picker 2026-12-13 "Account health & briefs"). The same read also returns
 * health SIGNALS — sentiment, competitor, budget, timing, champion, engagement — each a risk or a positive, each citing
 * the lines it rests on (dropped otherwise). The verdict is NOT the model's opinion: accountHealth() turns the cited
 * signals into a verdict by a rule stated below, so a manager can see exactly why an account reads "At risk".
 * Briefs written before signals existed carry none; their basis lacks HEALTH_MARK, so they read as stale and the panel
 * offers a fresh one — never a "healthy" read from a brief that was never asked about health.
 *
 * EXPANSION (Gong gap C-ACCT-09, founder standing go-ahead 2026-12-13). The same signals carry "expansion": an opening
 * to sell more — more people, teams or sites wanting it, another need the account said it has, growth plans that
 * would need more. Always a positive, always cited. HEALTH_MARK moved to v2 with it: a brief written under v1 was
 * never asked about expansion, so it reads stale (offer a fresh one) and expansionAsked() says "not asked", never
 * "no opening".
 */
import { basisKey, parseDealBrief, points, type DealBriefBody, type Point } from "./dealBrief";
import type { CallLines } from "./playbook";
import { parseJsonReply } from "@/lib/llm/parseJsonReply";

export { basisSessions } from "./dealBrief";

/** How many of the account's newest calls a brief reads, and the shared line budget. */
export const ACCOUNT_CALLS = 8;
export const ACCOUNT_LINES = 1400;

export const SIGNAL_KINDS = ["sentiment", "competitor", "budget", "timing", "champion", "engagement", "expansion"] as const;
export type SignalKind = (typeof SIGNAL_KINDS)[number];
export type Signal = Point & { kind: SignalKind; direction: "risk" | "positive" };
export type AccountBriefBody = DealBriefBody & { signals?: Signal[] };
const MAX_SIGNALS = 8;

/** Marks a basis whose brief was asked for health signals (prompt version). basisSessions ignores it. */
export const HEALTH_MARK = "#health-v2";
/** Was this brief asked about expansion (v2 or later)? A v1 brief's silence is "not asked", not "no opening". */
export const expansionAsked = (basis: string): boolean => /#health-v([2-9]|\d{2,})\b/.test(basis);
export const accountBasisKey = (calls: Array<{ sessionId: string; version: number }>): string => `${basisKey(calls)},${HEALTH_MARK}`;

export const ACCOUNT_BRIEF_SYSTEM = `You brief a sales manager on one customer account, using only the transcripts of its calls (they may be on
different deals with the same company). Answer as JSON only.

Return exactly:
{"standing": "...", "happened": [P], "risks": [P], "next": [P], "signals": [S]}
where P is {"text": "...", "cites": [{"call": <call number>, "seq": <line number>}]}
and S is {"kind": "sentiment" | "competitor" | "budget" | "timing" | "champion" | "engagement" | "expansion", "direction": "risk" | "positive", "text": "...", "cites": [...]}

- "standing": one plain sentence on where the relationship with this account stands now.
- "happened": what this account cares about most — its goals, priorities and what it has said it needs — at most 5.
- "risks": concerns, objections or blockers the account's people raised, at most 4.
- "next": the next steps the team should take with this account, each a short imperative (under 15 words), at most 4.
- "signals": evidence about the account's health, at most 8, each one kind:
  sentiment (how the account's people feel about us), competitor (another vendor in play or preferred),
  budget (money, price pushback, funding), timing (deadlines slipping or firm), champion (someone inside backing us,
  or that person leaving or going quiet), engagement (how involved the account's people are),
  expansion (an opening to sell more: more people, teams or sites wanting it, another need they said they have, growth
  that would need more — only what the account's people actually said; always "positive").
  "risk" when it threatens the relationship or deal, "positive" when it supports it.
- Every point and signal cites the lines it rests on: the call's number (C1, C2, ... as given) and the line's [number].
  A point with no line is not a point. Never guess, assume or invent. If the calls don't show something, leave it out.`;

/** The model's JSON → the brief plus its cited signals. null when the reply isn't usable (not stored). */
export function parseAccountBrief(raw: string, calls: CallLines[]): AccountBriefBody | null {
  const base = parseDealBrief(raw, calls);
  if (!base) return null;
  let j: Record<string, unknown> = {};
  try {
    j = parseJsonReply(raw) as Record<string, unknown>;
  } catch {
    return base;
  }
  const rawSignals = Array.isArray(j.signals) ? (j.signals as unknown[]) : [];
  const signals: Signal[] = [];
  for (const x of rawSignals) {
    const o = (x ?? {}) as { kind?: unknown; direction?: unknown };
    const kind = SIGNAL_KINDS.find((k) => k === o.kind);
    // An expansion signal is an opening, never a risk: one sent as a risk is not kept (the model mixed up the kind).
    const direction = o.direction === "risk" || o.direction === "positive" ? o.direction : null;
    if (kind === "expansion" && direction !== "positive") continue;
    if (!kind || !direction) continue;
    const [p] = points([x], calls, 1);
    if (p) signals.push({ ...p, kind, direction });
    if (signals.length >= MAX_SIGNALS) break;
  }
  // A standing line is kept when some cited point backs it — a cited signal counts (parseDealBrief only knows points).
  const standing = base.standing || (signals.length && typeof j.standing === "string" ? j.standing.trim().slice(0, 300) : "");
  return { ...base, standing, signals };
}

export type HealthVerdict = "at_risk" | "watch" | "healthy" | "unknown";

/**
 * The account's health, from its cited signals only. THE RULE (stated so it can be checked, like activity.ts):
 *   · no cited signal                        → unknown ("the calls don't show enough")
 *   · risks of two or more different kinds   → at_risk
 *   · risks of one kind                      → watch
 *   · no risk and at least one positive      → healthy
 * null when the brief was never asked about health (written before signals existed) — the panel offers a fresh one.
 */
export function accountHealth(brief: Pick<AccountBriefBody, "signals"> | null | undefined): { verdict: HealthVerdict; riskKinds: SignalKind[]; positives: number } | null {
  if (!brief || !Array.isArray(brief.signals)) return null;
  const riskKinds = [...new Set(brief.signals.filter((s) => s.direction === "risk").map((s) => s.kind))];
  const positives = brief.signals.filter((s) => s.direction === "positive").length;
  const verdict: HealthVerdict = riskKinds.length >= 2 ? "at_risk" : riskKinds.length === 1 ? "watch" : positives > 0 ? "healthy" : "unknown";
  return { verdict, riskKinds, positives };
}

/** The brief's cited expansion openings (C-ACCT-09). */
export const expansionSignals = (brief: Pick<AccountBriefBody, "signals"> | null | undefined): Signal[] => (brief?.signals ?? []).filter((x) => x.kind === "expansion" && x.direction === "positive");
