/**
 * A dash between two numbers, prices, times, months or days is a range, and reads as "to" (supervisor round 19,
 * 2026-12-24). The AI-dash cleaners turned every em or en dash into a comma, so "10–15 seats at $40–$60, Jan–Mar"
 * became "10, 15 seats at $40, $60, Jan, Mar": two prices and two months the call never mentioned. Run this BEFORE the
 * comma rule. A plain hyphen ("10-15", "day-to-day") is never touched: only en and em dashes and runs of "--".
 *
 * Only a dash written TIGHT (no space either side) is a range (supervisor round 20). A spaced dash is the clause dash
 * the model writes ("Revenue grew 20% — 15 new logos"), and reading it as "to" invents a range; it is left for the
 * comma rule. Months and days are whole words from a fixed list, so Mark, Marketing, Decision and Wedding never count.
 * A year written short ("2024–25") keeps a plain hyphen, which is how a person types it.
 */
// A price may carry a sign before it ("$", "¥", "A$", "₩"); a range written in quarters or fiscal years is a range too.
const CUR = String.raw`(?:[A-Z]{1,2}\$|[$€£¥₹₩₽₺₦])`;
// An amount may carry a short unit straight after it ("$1B", "3x", "2hrs") or a spaced one ("10 k", "9 am"). A percent
// is not one of them: "Churn fell 5%–3 reps left" is a clause, so a percent is a range only onto another percent
// (its own rule below; cross-exam round 23).
const NUM = String.raw`${CUR}?\d[\d,.]*(?:\s?(?:k|K|m|M|bn|am|pm|AM|PM)\b|[A-Za-z]{1,3}\b)?`;
// The amount after the dash, which may name its currency in letters first ("USD 60").
const NEXT_AMOUNT = String.raw`(?:[A-Z]{1,3}\s?)?${CUR}?\d`;
const PRICE = String.raw`${CUR}\d[\d,.]*(?:\s?(?:k|K|m|M|bn)\b|[A-Za-z]{1,3}\b)?`;
const PERIOD = String.raw`(?:[QH][1-4]|FY\d{2,4})\b`;
const MONTH = String.raw`(?:Jan|January|Feb|February|Mar|March|Apr|April|May|Jun|June|Jul|July|Aug|August|Sep|Sept|September|Oct|October|Nov|November|Dec|December)\b\.?`;
const DAY = String.raw`(?:Mon|Monday|Tue|Tues|Tuesday|Wed|Wednesday|Thu|Thur|Thurs|Thursday|Fri|Friday|Sat|Saturday|Sun|Sunday)\b\.?`;
// A tight en dash or "--" between two amounts is a range. A tight EM dash is how American writing joins two clauses
// ("Revenue grew 20%—15 new logos", "In 2023—40 reps left": cross-exam round 21), so it counts as a range only when
// both sides are the same kind of thing: two prices, two percents, two months, two days, two periods, or two plain
// numbers when the first is not a year ("10—15 seats" is a range; "In 2023—40 reps left" is not).
const EN = String.raw`(?:–|-{2,})`;
const ANY = String.raw`(?:[—–]|-{2,})`;

// A phone number written with dashes keeps plain hyphens, so it is not read as two ranges.
const PHONE = /(?<![\d–—-])(\d{3})[–—](\d{3})[–—](\d{4})(?![\d–—-])/g;
// A full stop or comma after it ends the sentence ("Call me on 555–1234."); one followed by a digit is a decimal
// ("555–1234.5"), not a phone number (cross-exam round 22).
const LOCAL_PHONE = /(?<![\d–—.,$-])(\d{3})[–—](\d{4})(?![\d–—%-]|[.,]\d)/g;
// "2024–25" or "FY2024–25": a year and the next one written short keep a plain hyphen, which is how a person types it.
const SHORT_YEAR = /(?<!\d)((?:19|20)(\d\d))–(\d\d)(?![\d%]|[,.]\d)/g;
const RANGES = [
  new RegExp(`(${NUM})${EN}(?=${NEXT_AMOUNT}|${MONTH})`, "g"),
  // A percent onto a percent ("40%–50%"), and a ticket or item number onto another ("#4521–#4530": supervisor round
  // 22; an em dash too, since two ticket numbers are the same kind). Only the same kind on both sides: "We ranked 2–#1"
  // and "fell 5%–3 reps" are clauses (cross-exam round 23).
  new RegExp(`(\\d[\\d,.]*\\s?%)${EN}(?=\\d[\\d,.]*\\s?%)`, "g"),
  new RegExp(`(#\\d+)${ANY}(?=#\\d)`, "g"),
  new RegExp(`(${PRICE})—(?=${CUR}\\d)`, "g"),
  /(\d[\d,.]*\s?%)—(?=\d[\d,.]*\s?%)/g,
  /(?<![\d.,%$])(?!(?:19|20)\d\d—)(\d[\d,.]*)—(?=\d[\d,.]*(?![\d,.%]|\s?%))/g,
  // Two amounts with the same short unit ("Grew 2x—3x", "4hrs—6hrs": supervisor round 22) are the same kind of thing.
  /(?<![\d.,%$])(\d[\d,.]*([A-Za-z]{1,3}))—(?=\d[\d,.]*\2\b)/g,
  // Spaced EN dash with a currency sign on both sides: "$40 – $60" is still a price range. A spaced EM dash stays the
  // clause dash ("Pricing: $40k — $10k up front").
  new RegExp(`(${PRICE})[ \\t]+–[ \\t]+(?=${CUR}\\d)`, "g"),
  new RegExp(`\\b(${PERIOD})${ANY}(?=${PERIOD})`, "g"),
  new RegExp(`\\b(${MONTH})${ANY}(?=${MONTH})`, "g"),
  new RegExp(`\\b(${DAY})${ANY}(?=${DAY})`, "g"),
];

// A dash straight onto a number after "(", ":", "=" or a word that names a value is a minus sign, with or without a
// currency sign between ("Net: –$5k" is a loss: cross-exam round 22).
const MINUS = new RegExp(
  String.raw`(^|[(:=][ \t]?|\b(?:to|by|from|of|at|is|was|were|are|hit|reached|minus|down)[ \t])[—–](?=${CUR}?\d)`,
  "gim",
);

export function dashRangesToWords(text: string): string {
  if (!text) return text;
  let out = text
    .replace(PHONE, "$1-$2-$3")
    .replace(LOCAL_PHONE, "$1-$2")
    .replace(SHORT_YEAR, (m, year: string, yy: string, next: string) => ((Number(yy) + 1) % 100 === Number(next) ? `${year}-${next}` : m));
  for (const re of RANGES) out = out.replace(re, "$1 to ");
  // What is left is a dash that is not a range. One at a line start is a list mark; one written straight onto a number
  // after "(", ":", "=" or a word that names a value ("to –5", "was –3%") is a minus sign, which the comma rule would
  // otherwise drop (cross-exam round 20). After anything else and a space it is a clause dash ("grew 20% —15 new
  // logos": cross-exam round 21), left for the comma rule.
  return out
    .replace(/^([ \t]*)[—–][ \t]+/gm, "$1• ")
    .replace(MINUS, "$1-");
}
