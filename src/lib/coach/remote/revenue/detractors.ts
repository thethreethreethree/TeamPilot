import { ROLE_LABEL, type DealRole } from "./accounts";

/**
 * Hidden detractors (Gong gap C-DEAL-70 "flag hidden detractors"). On request, the coach reads the deal's newest calls
 * for people on the CUSTOMER side whose own words show doubt, resistance or a reason to say no — and says whether each
 * is on the deal's contact list, and in what role. "Hidden" is the point: a person never added to the deal, or one
 * listed as a user or champion, who voiced the strongest objections.
 *
 * Guide, don't overtake: the rep may first say who they think is against the deal; the coach checks that guess against
 * the calls before adding anyone else. Every name it gives must rest on cited lines; with no such line it says none
 * was found. Nothing is stored and no one is labelled on the deal — the rep decides what to do with it.
 */
export const DETRACTOR_CALLS = 8;

export function detractorQuestion(p: { contacts: Array<{ name: string; role: string }>; guess: string | null }): string {
  const listed = p.contacts.length
    ? p.contacts.map((c) => `- ${c.name} (${ROLE_LABEL[c.role as DealRole] ?? "Other"})`).join("\n")
    : "- nobody yet";
  const guess = p.guess?.trim()
    ? `The rep thinks this person may be against the deal: "${p.guess.trim().slice(0, 200)}". Check that first: say whether the calls support it, citing the lines, or say plainly that they don't.`
    : "The rep hasn't named anyone.";
  return [
    "Look for hidden detractors on this deal: people on the CUSTOMER side whose own words show doubt, resistance, a competing preference, a budget or timing objection, or a reason to say no.",
    "The rep's people are never detractors; only people on the customer's side.",
    `The deal's contact list (name and role):\n${listed}`,
    guess,
    "For each person you find: their name as said on the call (or how they were introduced, if no name), what they said that shows it, citing the lines, and whether they are on the contact list above and in what role. Say \"not on the contact list\" when they aren't — that is what makes them hidden.",
    "Only what was said. Never guess at feelings, motives or anyone's personal life. If no customer said anything like this, say that no detractor was found on these calls.",
    "Under 180 words. Cite the lines as usual.",
  ].join("\n");
}
