/**
 * Whether a write's answer says nothing about whether it landed (review round 46).
 *
 * supabase-js hands back a failed fetch as status 0, but a gateway in front of the database can also answer for it:
 * 502, 503 or 504 with a page of its own, or 408 when the request timed out on the way. None of these is the
 * database's refusal, so the write may have landed. The web counts them the same way (src/lib/http/fetchJson.ts
 * answerMayHaveLanded). A real refusal (a policy, a raised exception, a duplicate) comes back as 4xx with the
 * database's own reason and is said as that reason.
 *
 * Pure, so it can be tested; kept apart from chat-api, which loads the native client.
 */
export function writeMayHaveLanded(status: number | null | undefined): boolean {
  return status === 0 || status === 408 || status === 502 || status === 503 || status === 504;
}
