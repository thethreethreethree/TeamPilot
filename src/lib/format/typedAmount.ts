/**
 * An amount a person typed, read once for every money field (2026-12-15).
 *
 * The fields used to strip every character that is not a digit or a dot and take Number of the rest. Text with no digit
 * stripped to "", which Number reads as 0 — so typing "abc" saved a deal, or submitted a forecast, at 0 — and two dots
 * read as NaN and were dropped while the box still showed them.
 *
 * Returns `"empty"` for nothing typed, `null` for text that is not an amount, else the number. Currency signs, spaces and
 * thousands commas are allowed ("$12,500.50"); a minus sign is not, since no money field here takes a negative.
 */
export function typedAmount(text: string): number | null | "empty" {
  const t = text.trim();
  if (!t) return "empty";
  const bare = t.replace(/[\s,$€£]/g, "");
  if (!/^(\d+\.?\d*|\.\d+)$/.test(bare)) return null;
  const v = Number(bare);
  return Number.isFinite(v) ? v : null;
}

/** What a money field says when the text is not an amount. */
export const NOT_AN_AMOUNT = "That amount isn't a number — type it like 12500 or 12,500.50.";
