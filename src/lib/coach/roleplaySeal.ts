import "server-only";
import { createHash, createHmac, hkdfSync, timingSafeEqual } from "node:crypto";

/**
 * The prospect's lines in an ASSIGNED practice are the server's own words, sealed (review 2026-12-20). Both sides of the
 * conversation come back from the browser at the review, so without a seal a rep could write the buyer's lines too, or
 * send an empty practice, and have it counted as an attempt (or a pass) on a scenario their manager assigned.
 *
 * Each prospect reply is sealed over the assignment, the rep, the conversation before it and the reply itself. At the
 * review every prospect line must carry its seal, so the buyer's words can't be invented, and no earlier line can be
 * changed afterwards (the next seal covers it). The rep's own lines are theirs to type.
 */
export type SealedLine = { role: "rep" | "prospect"; text: string; seal?: string };

function key(): Buffer {
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secret) throw new Error("practice seal key unavailable (SUPABASE_SERVICE_ROLE_KEY not set)");
  return Buffer.from(hkdfSync("sha256", secret, "elostate-roleplay", "practice-seal-v1", 32));
}

const historyHash = (before: Array<{ role: string; text: string }>) =>
  createHash("sha256").update(JSON.stringify(before.map((m) => [m.role, m.text]))).digest("hex");

/**
 * The fingerprint of a whole practice (each line's side and text, in order; seals left out): an assignment grades one
 * conversation once (0557), since the AI grader can score the same practice differently each time it is sent.
 */
export const practiceFingerprint = (lines: Array<{ role: string; text: string }>): string => historyHash(lines);

/** The seal of the prospect line that follows `before`. */
export function sealReply(a: { assignmentId: string; repId: string }, before: Array<{ role: string; text: string }>, reply: string): string {
  return createHmac("sha256", key()).update(`${a.assignmentId}|${a.repId}|${historyHash(before)}|${reply}`).digest("base64url");
}

/**
 * Whether a practice can be graded as an assigned attempt: at least one line from each side, and every prospect line
 * sealed for this assignment and rep, in this order. Returns the reason it can't, or null.
 */
export function unsealedReason(a: { assignmentId: string; repId: string }, lines: SealedLine[]): string | null {
  if (!lines.some((m) => m.role === "rep") || !lines.some((m) => m.role === "prospect")) {
    return "Practice with the prospect first: at least one exchange is needed before it's graded.";
  }
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i]!;
    if (m.role !== "prospect") continue;
    const want = Buffer.from(sealReply(a, lines.slice(0, i), m.text));
    const got = Buffer.from(m.seal ?? "");
    if (got.length !== want.length || !timingSafeEqual(got, want)) {
      return "This practice's conversation doesn't match the one played here. Start it again from your assigned practice.";
    }
  }
  return null;
}
