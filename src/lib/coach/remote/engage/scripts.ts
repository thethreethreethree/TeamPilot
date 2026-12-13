/**
 * Call scripts by persona (0475; Gong gap C-ENG-53). A script is kept in the template library with a persona — who it
 * is for, by role or title in the rep's own words. On a call step the scripts for the contact's role are offered first.
 *
 * Matching is plain and shown, not scored: a script fits when every word of its persona appears among the words of the
 * contact's title ("VP Operations" fits "VP of Operations, North"), ignoring case, punctuation and small joining words.
 * A script with no persona is for anyone. Nothing is matched by a person's name.
 */
const JOINERS = new Set(["of", "the", "and", "for", "a", "an", "&", "at", "in", "to"]);

export function personaWords(text: string | null | undefined): string[] {
  return (text ?? "")
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length > 0 && !JOINERS.has(w));
}

/** Does a script written for `persona` fit someone with this `title`? A script with no persona fits no one in particular. */
export function personaFits(persona: string | null | undefined, title: string | null | undefined): boolean {
  const want = personaWords(persona);
  if (want.length === 0) return false;
  const have = new Set(personaWords(title));
  return want.every((w) => have.has(w));
}

export type ScriptLike = { id: string; name: string; persona?: string | null };

/**
 * The scripts for a call, split for the picker: those written for this person's role first, then the rest (each list
 * in the order given — the library's, by name). With no title on the contact, nothing is "for them".
 */
export function scriptsForCall<T extends ScriptLike>(scripts: T[], title: string | null | undefined): { forThem: T[]; others: T[] } {
  const forThem: T[] = [];
  const others: T[] = [];
  for (const s of scripts) (personaFits(s.persona, title) ? forThem : others).push(s);
  return { forThem, others };
}
