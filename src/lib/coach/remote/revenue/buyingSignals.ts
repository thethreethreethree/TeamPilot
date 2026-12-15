import { CHAMPION_DAYS, DEFAULT_RISK_LIMITS, dealRisk, lastContactAt, type RiskLimits } from "../dealRisk";

/**
 * Buying signals (Gong gap C-DEAL-49 "buying signals, positive and negative"). The negative side is dealRisk's own
 * warnings, consumed as its verdict (§2.2) — never re-derived here. This adds the POSITIVE side, from the same facts the
 * warnings read, each raised only when its fact was read (an unread fact raises nothing, as in dealRisk):
 *   · warming            — the customer warmed over the last call (dealSentiment);
 *   · next_call_booked   — a next call is booked today or later;
 *   · recent_contact     — a call or customer reply within the company's gone-quiet limit;
 *   · pricing_discussed  — pricing came up on the deal's calls (rss_deal_signals);
 *   · power_engaged      — a Director, VP or C-level contact was on a call within the close window;
 *   · champion_active    — a contact marked champion was on a call within CHAMPION_DAYS;
 *   · contract_sent / contract_signed — the contract's latest status.
 * A closed deal has no signals. Pure.
 */
export const BUYING_SIGNALS = ["warming", "next_call_booked", "recent_contact", "pricing_discussed", "power_engaged", "champion_active", "contract_sent", "contract_signed"] as const;
export type BuyingSignal = (typeof BUYING_SIGNALS)[number];

export function buyingSignalWords(l: RiskLimits = DEFAULT_RISK_LIMITS): Record<BuyingSignal, string> {
  return {
    warming: "The customer warmed up over the last call",
    next_call_booked: "The next call is booked",
    recent_contact: `A call or reply in the last ${l.quietDays} days`,
    pricing_discussed: "Pricing has been discussed",
    power_engaged: `A Director, VP or C-level contact was on a call in the last ${l.closeWindowDays} days`,
    champion_active: `Your champion was on a call in the last ${CHAMPION_DAYS} days`,
    contract_sent: "The contract has been sent",
    contract_signed: "The contract is signed",
  };
}

type In = Parameters<typeof dealRisk>[0];
const DAY = 86_400_000;
const POWER = new Set(["c_level", "vp", "director"]);

export function buyingSignals(p: In, today: string, limits: RiskLimits = DEFAULT_RISK_LIMITS, tz?: string | null): { positive: BuyingSignal[]; negative: ReturnType<typeof dealRisk>["reasons"]; level: ReturnType<typeof dealRisk>["level"] } {
  const risk = dealRisk(p, today, limits, tz);
  if (p.status !== "open") return { positive: [], negative: [], level: risk.level };
  const todayMs = Date.parse(`${today}T12:00:00Z`);
  const within = (iso: string | null | undefined, days: number) => !!iso && todayMs - Date.parse(iso) <= days * DAY;
  const out: BuyingSignal[] = [];
  if (p.sentiment?.last === "warming") out.push("warming");
  if (p.nextCallDate && p.nextCallDate >= today) out.push("next_call_booked");
  if (within(lastContactAt(p), limits.quietDays)) out.push("recent_contact");
  const sig = p.signals;
  if (sig) {
    if (sig.pricingMentioned) out.push("pricing_discussed");
    if (sig.contacts.some((c) => POWER.has(c.rank) && within(c.lastOnCall, limits.closeWindowDays))) out.push("power_engaged");
    if (sig.contacts.some((c) => c.role === "champion" && within(c.lastOnCall, CHAMPION_DAYS))) out.push("champion_active");
  }
  if (p.contract === "sent") out.push("contract_sent");
  if (p.contract === "signed") out.push("contract_signed");
  return { positive: out, negative: risk.reasons, level: risk.level };
}
