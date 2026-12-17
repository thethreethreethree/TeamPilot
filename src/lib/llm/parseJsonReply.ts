/**
 * Parse a model's JSON reply. Models often wrap JSON in a ```json fence or add a line before it; JSON.parse on the raw
 * text then throws and a billed call ends as "malformed response, try again" (review 2026-12-17: ten API routes parsed
 * r.text raw while src/lib/coach/remote/* stripped fences with a copied regex). Order:
 *   1. the text as it is;
 *   2. with a surrounding code fence removed;
 *   3. the outermost {...} or [...] span in the text.
 * Throws a SyntaxError when none parses, so callers keep their existing malformed-reply branch.
 */
export function parseJsonReply(text: string): unknown {
  const raw = String(text ?? "").trim();
  try {
    return JSON.parse(raw);
  } catch {
    /* fall through */
  }
  const unfenced = raw.replace(/^```[a-zA-Z]*\s*/, "").replace(/\s*```\s*$/, "").trim();
  if (unfenced !== raw) {
    try {
      return JSON.parse(unfenced);
    } catch {
      /* fall through */
    }
  }
  for (const [open, close] of [["{", "}"], ["[", "]"]] as const) {
    const a = unfenced.indexOf(open);
    const b = unfenced.lastIndexOf(close);
    if (a >= 0 && b > a) {
      try {
        return JSON.parse(unfenced.slice(a, b + 1));
      } catch {
        /* try the next shape */
      }
    }
  }
  throw new SyntaxError("The model's reply was not JSON.");
}
