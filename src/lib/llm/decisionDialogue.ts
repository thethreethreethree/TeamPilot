import { coerceJsonText } from "@/lib/llm/coerceJson";

/**
 * The System's decision-dialogue response: one shape, one check (audit 2026-12-15).
 *
 * proposeDecisionDialogue asks the model for strict JSON but nothing enforced the shape, and it is capped at 900
 * tokens. The three routes that run it passed whatever parsed straight on — and the in-thread route SAVED it. A reply
 * without `suggestion` then crashed every render of the card (`suggestion.action` on undefined) for everyone in the
 * thread, from then on. Fresh replies go through parseDecisionDialogue (incomplete → null → the route answers 502 and
 * nothing is saved); rows already stored go through storedDecisionDialogue, which never throws on an old shape.
 */
export interface DecisionDialogueResponse {
  engagement: string;
  addedPerspective: string;
  suggestion: { action: string; why: string };
  comparison: string;
}

const str = (v: unknown): string => (typeof v === "string" ? v.trim() : "");

/** A fresh model reply, or null when it isn't JSON or is missing any part the card shows (addedPerspective may be empty). */
export function parseDecisionDialogue(text: string): DecisionDialogueResponse | null {
  let o: unknown;
  try {
    o = JSON.parse(coerceJsonText(text));
  } catch {
    return null;
  }
  if (typeof o !== "object" || o === null) return null;
  const r = storedDecisionDialogue(o);
  if (!r || !r.engagement || !r.suggestion.action || !r.suggestion.why || !r.comparison) return null;
  return r;
}

/** A response already stored: missing parts read as empty text, never a crash. Not an object → null. */
export function storedDecisionDialogue(v: unknown): DecisionDialogueResponse | null {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  const s = (typeof o.suggestion === "object" && o.suggestion !== null ? o.suggestion : {}) as Record<string, unknown>;
  return {
    engagement: str(o.engagement),
    addedPerspective: str(o.addedPerspective),
    suggestion: { action: str(s.action), why: str(s.why) },
    comparison: str(o.comparison),
  };
}

export const DIALOGUE_INCOMPLETE = "The System's response came back incomplete. Try again.";
