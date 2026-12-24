/**
 * What a finance "Could not load <subject>" banner adds after its own sentence: ": <reason>", or nothing when the reason
 * only repeats that the same thing could not load. Each banner reads
 * `Could not load X{loadErrorSuffix(err, "X")}.` — before this, a route's own "Could not load inventory." came out as
 * "Could not load inventory: Could not load inventory.." (review 2026-12-24).
 *
 * A reason is dropped only when it restates the banner's OWN subject. On a page that reads several lists, the failing
 * read names itself ("Could not load the accounting periods.") and that is the reason, so it is kept whole
 * (cross-examination 2026-12-24).
 *
 *   ("Could not load cards.", "your cards")                       → ""
 *   ("Could not load payroll runs.", "payroll")                   → ""
 *   ("Could not load the 1099 worksheet: Invalid year.", "the 1099 worksheet") → ": Invalid year"
 *   ("Couldn't load the accounting periods.", "payroll")          → ": Couldn't load the accounting periods"
 *   ("Invalid year.", "the 1099 worksheet")                       → ": Invalid year"
 */
/**
 * Added after the reason when a page that already shows figures could not refresh them: the figures stay, and this
 * says they may be old (supervisor review 2026-12-24). loadErrorSuffix judges the reason without it, then puts it back.
 */
export const KEPT_CLAUSE = "What is shown is from the last load and may be out of date";
const KEPT_TAIL = new RegExp(`\\.?\\s*${KEPT_CLAUSE}\\.?$`);

const RESTATED = /^(?:could not|couldn['\u2019]t) (?:load|compute|read|build|check(?: for)?)\b\s*([^.:\u2014]*?)\s*(?:right now\s*)?(?:[:\u2014]\s*([\s\S]*))?$/i;
const FILLER = new Set(["the", "your", "this", "these", "our", "a", "an", "of", "for"]);

const trimDots = (s: string) => s.trim().replace(/\.+$/, "").trim();
/** Content words, roughly stemmed, so "scheduled payments" and "payment schedules" are the same subject. */
const words = (s: string) =>
  s
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w && !FILLER.has(w))
    .map((w) => w.replace(/(?:ed|es|e|s|d)$/, ""));

export function loadErrorSuffix(error: string | null | undefined, subject = ""): string {
  const raw = error ?? "";
  if (KEPT_TAIL.test(raw)) {
    const head = reasonSuffix(raw.replace(KEPT_TAIL, ""), subject);
    return `${head}. ${KEPT_CLAUSE}`;
  }
  return reasonSuffix(raw, subject);
}

function reasonSuffix(error: string, subject: string): string {
  const reason = trimDots(error);
  if (!reason) return "";
  const m = reason.match(RESTATED);
  if (!m) return `: ${reason}`;
  const said = words(m[1] ?? "");
  const own = words(subject);
  const sameSubject =
    (m[1] ?? "").trim() === "" || // "Could not load." says nothing beyond the banner ("this right now" does say something)
    (own.length > 0 && said.length > 0 && said.every((w) => own.includes(w))) ||
    (own.length > 0 && own.every((w) => said.includes(w)) && said.length - own.length <= 1);
  if (!sameSubject) return `: ${reason}`;
  const after = trimDots(m[2] ?? "");
  return after ? `: ${after}` : "";
}
