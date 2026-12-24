/**
 * The single money formatter for every finance surface. Before this, the statements page used
 * toLocaleString (thousands separators: "$1,234,567.00") while AP/AR/Expenses/Recurring used a bare
 * toFixed(2) ("$1234567.00") — the same value rendered inconsistently across sibling pages, which
 * reads as unpolished in a financial product. One helper keeps them consistent and de-duplicates the
 * five near-identical copies.
 *
 * Presentation only — never money math (all authoritative money math is SQL; see the money-math
 * boundary audit). A non-finite/nullish input renders as $0.00 rather than "$NaN".
 */
export function formatMoney(n: number | null | undefined): string {
  const v = Number(n);
  // Under half a cent shows as zero, never "$-0.00": a float leftover (0.1 + 0.2 - 0.3 = 5.5e-17, or minus it) or a
  // sub-cent ledger remainder would otherwise print a signed zero, which reads as money owed on a statement that balances.
  const shown = Number.isFinite(v) && Math.abs(v) >= 0.005 ? v : 0;
  // The sign goes before the dollar sign ("-$50.00"), as formatMoneyCompact writes it; "$-50.00" sat beside it in the same
  // tables (supervisor 2026-12-24).
  return `${shown < 0 ? "-" : ""}$${Math.abs(shown).toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

/**
 * The finance hub's short money: $1.23M, $45.6K, $12.34. Under half a cent is zero with no sign (a sub-cent ledger
 * remainder printed "-$0.00"), and a value that would round up to the next unit is written in it ($999,960 is
 * "$1.00M", not "$1000.0K"). Presentation only, like formatMoney.
 */
export function formatMoneyCompact(n: number | null | undefined): string {
  const v = Number(n);
  const shown = Number.isFinite(v) && Math.abs(v) >= 0.005 ? v : 0;
  const abs = Math.abs(shown);
  const sign = shown < 0 ? "-" : "";
  if (abs >= 999_950) return `${sign}$${(abs / 1_000_000).toFixed(2)}M`;
  if (abs >= 999.995) return `${sign}$${(abs / 1_000).toFixed(1)}K`;
  return `${sign}$${abs.toFixed(2)}`;
}

/**
 * The amount a ledger check is off by. The books-integrity alarm fires on any difference at all (debits !== credits),
 * and the ledger keeps four decimals (numeric(19,4)), so a difference under half a cent is written to four places:
 * "OFF by $0.0040", never "OFF by $0.00" (cross-examination 2026-12-24). A cent or more reads as formatMoney.
 */
export function formatLedgerDifference(n: number | null | undefined): string {
  const v = Number(n);
  if (!Number.isFinite(v) || v === 0) return formatMoney(0);
  if (Math.abs(v) >= 0.005) return formatMoney(v);
  // Below a ten-thousandth it is written as zero, with no sign ("$-0.0000" would be a signed zero, cross-examination).
  if (Math.abs(v) < 0.00005) return "$0.0000";
  return `${v < 0 ? "-" : ""}$${Math.abs(v).toFixed(4)}`;
}

/**
 * Client-side tax auto-calc for the bill/invoice line editors (AP + AR duplicated this inline).
 * ENTRY CONVENIENCE ONLY — the authoritative tax posting is SQL (fin_approve_bill / fin_issue_invoice
 * sum the stored tax_amount into the 1200/2100 legs). This just prefills the editable tax field from
 * the selected code's rate: tax = amount × rate%. Returns a 2-decimal string (matching the line field's
 * shape); a non-finite amount or rate yields "0.00". The user can override the result afterward.
 */
/**
 * Parse a user-typed amount from a finance form field into a number. The finance inputs are
 * inputMode="decimal" TEXT fields (inputMode only hints the mobile keyboard — it doesn't restrict
 * typing), so a user can enter "$1,234.56" or "1,234.56", and a bare Number() of that is NaN → the
 * submit sends null and the API rejects, or the live total silently zeroes the line. This strips a
 * currency symbol, thousands commas, and whitespace, then Number()s the rest; a leading "-" (the
 * normal way to type a negative) is preserved. Returns NaN when there's no parsable number so callers
 * can guard or default (`parseMoneyInput(x) || 0`). NOTE: unlike bankCsv.parseAmount this does NOT
 * accept parenthesized / trailing-minus negatives — those are bank-export notations, not form input.
 */
export function parseMoneyInput(raw: string | number | null | undefined): number {
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : NaN;
  const s = (raw ?? "").replace(/[$,\s]/g, "");
  if (s === "" || s === "-" || s === "." || s === "-.") return NaN;
  const n = Number(s);
  return Number.isFinite(n) ? n : NaN;
}

export function computeLineTax(
  amount: number | string | null | undefined,
  ratePct: number | null | undefined,
): string {
  const a = Number(amount);
  const r = Number(ratePct);
  const safeA = Number.isFinite(a) ? a : 0;
  const safeR = Number.isFinite(r) ? r : 0;
  // Compute the tax on INTEGER cents so the multiply never drifts. `safeA * safeR`
  // is the tax in cents (dollars × percent-points), but computing it directly in
  // float lets a TRUE half-cent land just below .5 and round DOWN — e.g. 8.20 @ 7.5%
  // is truly 0.615 (61.5¢), yet `8.2 * 7.5 = 61.4999…` → Math.round → 61 → "0.61",
  // a cent light. (An earlier version's comment claimed Math.round on the product
  // fixed this; it did NOT — the PRODUCT itself carried the drift, and the unit test
  // missed it because its half-cent cases happened to be float-exact.) Staging on
  // integers removes the drift: amount → integer cents, rate → ×100 (so 2dp rates
  // like 7.5% → 750 stay exact), multiply as exact integers, divide back, then round
  // to the nearest cent (half-up; amount/rate are non-negative on a real tax line).
  // This is the never-float-for-money discipline — the authoritative SQL still owns
  // the posting, but the prefill (which is what stores unless overridden) is now exact.
  // Scale amount to integer cents (money is 2dp) and the RATE by 1e4 — enough to
  // hold real tax rates without pre-rounding them: 2dp (7.5→75000), and the 3dp
  // local sales-tax rates that exist (7.125%→71250, 8.375%→83750). Scaling the
  // rate by only 100 would round 7.125%→7.13% BEFORE the math, over-charging a cent
  // on some amounts (e.g. 200 @ 7.125% → 14.26 vs the true 14.25). The integer
  // product is exact (well under MAX_SAFE_INTEGER for any real amount×rate), so only
  // the final /1e6 + round touches float, at the cent granularity — half-up.
  const aCents = Math.round(safeA * 100); // amount in integer cents
  const rScaled = Math.round(safeR * 10000); // ratePct × 1e4 (2–3dp rates stay exact)
  const taxCents = Math.round((aCents * rScaled) / 1_000_000); // exact nearest cent
  return (taxCents / 100).toFixed(2);
}
