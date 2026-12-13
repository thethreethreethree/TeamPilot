import { looseKey } from "./accountMatch";

/**
 * Which open deal a call most likely belongs to (Gong C-PLAT-17, automatic activity mapping). A SUGGESTION: the call's
 * rep sees it pre-selected with its reason and adds the call themselves (§3.3 — nothing is linked on a guess; a wrong
 * link would feed the deal's brief, fields and agents another customer's words). Pure, so it is tested.
 *
 * Two rules, each a fact the rep entered:
 *   · name — the call's client name names the deal or its organization (case, punctuation, accents and one trailing
 *     legal suffix ignored, accountMatch.looseKey), whole words only, never on a generic word like "demo";
 *   · next_call — the deal's next call was booked for the day the call happened, in the rep's own day.
 * The deal with the most rules wins; a tie at the top suggests nothing (two equally likely deals is a question for the
 * rep, not a pick).
 */
export type MatchWhy = "name" | "next_call";
export type DealSuggestion = { id: string; why: MatchWhy[] };

/** Words too general to name a customer on their own (a deal called "Demo" must not claim every demo call). */
const GENERIC = new Set(["demo", "call", "meeting", "discovery", "intro", "introduction", "follow up", "followup", "sales", "prospect", "new prospect", "unnamed prospect", "customer", "client", "check in", "sync", "kickoff", "kick off", "onboarding", "renewal", "proposal", "test"]);

function names(label: string, deal: string | null): boolean {
  const l = looseKey(label);
  const d = deal ? looseKey(deal) : "";
  if (!l || !d || GENERIC.has(d) || d.length < 3) return false;
  if (l === d) return true;
  // Whole words: "acme" names "acme discovery call", never "acmewidgets".
  return d.length >= 4 && ` ${l} `.includes(` ${d} `);
}

/** The rep's calendar day of an instant; offsetMin is the browser's getTimezoneOffset (minutes behind UTC). */
export function localDayAt(iso: string, offsetMin: number): string | null {
  const t = Date.parse(iso);
  return Number.isNaN(t) ? null : new Date(t - offsetMin * 60_000).toISOString().slice(0, 10);
}

export function suggestDeal(
  call: { label: string | null; day: string | null },
  deals: Array<{ id: string; name: string | null; organization: string | null; nextCallDate: string | null }>,
): DealSuggestion | null {
  const scored = deals
    .map((d) => {
      const why: MatchWhy[] = [];
      if (call.label && (names(call.label, d.name) || names(call.label, d.organization))) why.push("name");
      if (call.day && d.nextCallDate === call.day) why.push("next_call");
      return { id: d.id, why };
    })
    .filter((s) => s.why.length > 0)
    .sort((a, b) => b.why.length - a.why.length);
  if (!scored.length) return null;
  if (scored[1] && scored[1].why.length === scored[0]!.why.length) return null;
  return scored[0]!;
}
