/**
 * An Ask over a set of calls whose answer was lost (Gong builder 4, C-AI-36). The coach may still be answering, or may
 * have answered and saved it as one of the asker's saved questions (askCoach saves the question, as its title cut to
 * 120 characters, on the calls that had a transcript). Pressing Ask again would pay for the same answer twice, so the
 * box reads the saved questions back first. Pure and browser-safe: AskCalls and its tests use it.
 */
export type SavedQuestion = { id: string; title: string; sessionIds: string[]; createdAt?: string };
export type SavedTurn = { role: "user" | "coach"; content: string; citations?: unknown[] };

/** askCoach's chat title: the trimmed question, cut to 120 characters. */
export const askTitle = (q: string) => q.trim().slice(0, 120);
/** The search term for the saved questions (the route takes 2 to 100 characters). */
export const askSearchTerm = (q: string) => q.trim().slice(0, 100).trim();

/** The ids of the saved questions with this title — taken before a press, to tell a new one from an older one. */
export function savedFor(q: string, chats: SavedQuestion[]): Set<string> {
  const t = askTitle(q);
  return new Set(chats.filter((c) => c.title === t).map((c) => c.id));
}

/**
 * The saved question that holds the lost answer: the same title, every call in it one that was asked, and not one of
 * those known before the press. `before` null (the list could not be read then): a match may be an older one, "unclear".
 */
export function findLostChat(q: string, askedIds: string[], before: Set<string> | null, chats: SavedQuestion[]): { chat: SavedQuestion; unclear: boolean } | null {
  const t = askTitle(q);
  const asked = new Set(askedIds);
  const chat = chats.find((c) => c.title === t && c.sessionIds.length > 0 && c.sessionIds.every((s) => asked.has(s)) && !(before?.has(c.id) ?? false));
  return chat ? { chat, unclear: before === null } : null;
}

/** The coach's last answer to this question in a saved chat's turns, or null when none was saved. */
export function answerIn<T extends SavedTurn>(turns: T[], q: string): T | null {
  const text = q.trim();
  for (let i = turns.length - 2; i >= 0; i--) {
    const next = turns[i + 1]!;
    if (turns[i]!.role === "user" && turns[i]!.content.trim() === text && next.role === "coach") return next;
  }
  return null;
}
