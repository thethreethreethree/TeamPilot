/**
 * Engage E33 (Gong F8.3 speaker-to-person matching, by name). When a call's customer side has been given a name (0343,
 * by a person on the call page), the contact on the deal's account with that name is offered as who was on the call —
 * to be confirmed, never linked on its own (revenue plan R2: a call's people are confirmed by a person).
 *
 * The rule, like Gong's display-name match: the full name, ignoring case, accents, punctuation and extra spaces; or,
 * when the name given is a single word, the one contact whose first name it is. Two contacts that fit is no match —
 * guessing between them would put the wrong person on the call. Pure, so the rule is tested.
 */
export type MatchContact = { id: string; name: string | null };

const norm = (s: string) =>
  s
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    // An apostrophe joins a name ("O'Brien" = "OBrien"); any other punctuation separates words ("Lee-Smith" = "Lee Smith").
    .replace(/['’ʼ]/g, "")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();

export function matchSpeaker<C extends MatchContact>(speakerName: string | null | undefined, contacts: C[]): C | null {
  const said = norm(speakerName ?? "");
  if (!said) return null;
  const named = contacts.filter((c) => c.name && norm(c.name));
  const full = named.filter((c) => norm(c.name!) === said);
  if (full.length === 1) return full[0]!;
  if (full.length > 1) return null;
  if (said.includes(" ")) return null;
  const first = named.filter((c) => norm(c.name!).split(" ")[0] === said);
  return first.length === 1 ? first[0]! : null;
}
