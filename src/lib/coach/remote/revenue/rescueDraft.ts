import type { RiskReason } from "../dealRisk";

/**
 * The deal rescue email (Gong gap C-AI-14 "Deal Rescue Agent": analyse why a deal is slipping and draft the outreach that
 * re-engages it). The analysis is the deal's own warnings — dealRisk's verdict at the company's limits, consumed (§2.2);
 * this only says which of them a customer email can answer, and asks the coach for one. Pure.
 *
 * A warning about the customer going silent or cooling can be answered by an email; one about the rep's own records
 * (no to-do, no amount, a close date before the next call) cannot — those are fixed in the deal, not in the inbox.
 */
export const RESCUE_REASONS: ReadonlySet<RiskReason> = new Set<RiskReason>(["gone_quiet", "ghosted", "missed_next_call", "no_reply_after_sent", "cooled", "champion_quiet", "past_close_date", "stalled"]);

/** The deal's warnings an email can answer, in dealRisk's order. */
export const rescueReasons = (reasons: RiskReason[]): RiskReason[] => reasons.filter((r) => RESCUE_REASONS.has(r));

export function rescueQuestion(p: { contactName: string | null; warnings: string[] }): string {
  const to = p.contactName ? p.contactName : "the customer";
  return [
    `Write a short email to re-engage a deal that is slipping.`,
    `You are writing AS the rep (the person who sends and signs it) TO ${to}, the customer on these calls — never to the rep.`,
    `What the deal shows right now: ${p.warnings.join("; ")}.`,
    `Open from the last thing the customer said they cared about on these calls, in their own words where you can, and ask for one small, easy next step — a short call or a one-line reply.`,
    `Never invent a price, discount, date, name, result or promise. Never mention warnings, scores or this tool. No guilt, no pressure, no "just checking in".`,
    `Add no link.`,
    `Under 120 words. Reply with the email text only — no subject line, no notes to me. Cite the lines you used as usual.`,
  ].join("\n");
}
