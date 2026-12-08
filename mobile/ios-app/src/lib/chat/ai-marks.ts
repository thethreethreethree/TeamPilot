/**
 * Reading the chat_ai_marks verdict (0454). Split from `chat-api.ts` because that file imports the native Supabase
 * client; this one imports nothing, so it is tested directly.
 */

/**
 * The ids from chat_ai_marks as a set. Pure, so it is tested without a network. A failed call reads as "no marks":
 * hiding a mark the caller may see costs a badge, and the other way round would show one they may not.
 */
export function markedIds(data: unknown, error: unknown): Set<string> {
  if (error || !Array.isArray(data)) return new Set();
  // A set of uuids comes back from PostgREST as bare strings or as { chat_ai_marks: id } rows depending on its
  // version; both are read, so an upgrade can't silently hide every mark.
  const ids = data.map((x) =>
    typeof x === 'string' ? x : (x as { chat_ai_marks?: unknown } | null)?.chat_ai_marks,
  );
  return new Set(ids.filter((x): x is string => typeof x === 'string'));
}
