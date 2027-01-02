import { NextResponse } from "next/server";

/**
 * A call erased at a customer's request (§3.1.1) refuses every write of text about it (0615, 0616's triggers): the
 * database raises "RSS: call erased …". One check and one sentence for every writer (supervisor round 71), so a person
 * is told the truth, never "try again" or "your recording is safe" on a call that can never take the write.
 */
export const CALL_ERASED_LINE = "This call was erased at a customer's request, so nothing can be added to it.";

/** Was this write refused because the call was erased? Reads a Supabase error or a thrown Error. */
export function isCallErasedRefusal(error: unknown): boolean {
  if (!error) return false;
  const message = typeof error === "string" ? error : typeof error === "object" && error !== null && "message" in error ? String((error as { message?: unknown }).message ?? "") : "";
  return message.includes("RSS: call erased");
}

/** The answer a route gives for it: 410 Gone, with the one sentence and `erased: true` for the screen to act on. */
export function callErasedResponse(): NextResponse {
  return NextResponse.json({ error: CALL_ERASED_LINE, erased: true }, { status: 410 });
}

/**
 * Whether the call is erased (coaching_sessions.erased_at, 0615): asked before a paid AI read, so an erased call is told
 * the truth instead of "too little transcript yet", and again after a write that failed without saying why. null when
 * the read failed or the column isn't there yet; the caller then answers as it did before.
 */
export async function callIsErased(db: { from: (t: string) => unknown }, sessionId: string): Promise<boolean | null> {
  try {
    const q = db.from("coaching_sessions") as { select: (c: string) => { eq: (k: string, v: string) => { maybeSingle: () => PromiseLike<{ data: { erased_at?: string | null } | null; error: unknown }> } } };
    const { data, error } = await q.select("erased_at").eq("id", sessionId).maybeSingle();
    if (error || !data) return null;
    return Boolean(data.erased_at);
  } catch {
    return null;
  }
}

/**
 * Which of these calls are erased, read in chunks: an Ask leaves them out (they have no words left), and an answer
 * written before the erasure, still listing one, is not saved (review round 72). null when the read failed or the
 * column isn't there yet.
 */
export async function erasedAmong(db: { from: (t: string) => unknown }, sessionIds: string[]): Promise<Set<string> | null> {
  const erased = new Set<string>();
  try {
    for (let i = 0; i < sessionIds.length; i += 100) {
      const chunk = sessionIds.slice(i, i + 100);
      const q = db.from("coaching_sessions") as { select: (c: string) => { in: (k: string, v: string[]) => PromiseLike<{ data: Array<{ id: string; erased_at?: string | null }> | null; error: unknown }> } };
      const { data, error } = await q.select("id, erased_at").in("id", chunk);
      if (error || !data) return null;
      for (const r of data) if (r.erased_at) erased.add(String(r.id));
    }
  } catch {
    return null;
  }
  return erased;
}

/** A write about several calls refused because one was erased in the last few minutes (0618): a retry later can work. */
export function isJustErasedRefusal(error: unknown): boolean {
  if (!isCallErasedRefusal(error)) return false;
  const message = typeof error === "object" && error !== null && "message" in error ? String((error as { message?: unknown }).message ?? "") : String(error);
  return message.includes("just erased");
}
