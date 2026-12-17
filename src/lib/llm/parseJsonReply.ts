import { coerceJsonText } from "@/lib/llm/coerceJson";

/**
 * Parse a model's JSON reply: JSON.parse over coerceJsonText (src/lib/llm/coerceJson.ts), which strips a code fence
 * and finds the JSON span after a lead-in. One implementation (A13): this is only the parse step on top of it, for
 * call sites that used JSON.parse(r.text) or a copied fence regex (review 2026-12-17). Throws a SyntaxError when the
 * reply holds no JSON, so callers keep their existing malformed-reply branch.
 */
export function parseJsonReply(text: string): unknown {
  return JSON.parse(coerceJsonText(String(text ?? "")));
}
