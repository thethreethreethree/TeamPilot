import { z } from "zod";

/**
 * A money amount as the ledger stores it (2026-12-21): every money column is numeric(19,4) — at most 4 decimal places
 * and under 10^15. An amount with more decimals was rounded on insert while the check beside it used the unrounded
 * value, so a payment of 99.99995 on a 100.00 bill was stored as 100.0000, passed the overpayment check as 99.99995,
 * and left the bill neither paid nor payable. Refused here instead, with the reason, before anything is written.
 *
 * Defined once and used by every finance route that takes an amount (CLAUDE.md §2.2: one rule, not one per route).
 */
export const MONEY_MAX = 1e15;

/** True when a finite number has at most 4 decimal places (tolerant of binary float noise, e.g. 0.1 + 0.2). */
export function hasAtMostFourDecimals(n: number): boolean {
  if (!Number.isFinite(n)) return false;
  const scaled = n * 10_000;
  // The tolerance is a double's own rounding at this size (a few ulps), never a fraction of the amount: a relative
  // tolerance let 99.99995 through as 999999.5 "close enough" to a whole number.
  return Math.abs(scaled - Math.round(scaled)) <= Math.max(1e-9, Math.abs(scaled) * Number.EPSILON * 8);
}

const base = z
  .number()
  .finite()
  .refine((n) => Math.abs(n) < MONEY_MAX, "That amount is too large.")
  .refine(hasAtMostFourDecimals, "Use at most 4 decimal places for an amount.");

/** Any amount, signed (a bank line, a budget, an adjustment). */
export const Money = base;
/** An amount above zero (a payment, an invoice line). */
export const PositiveMoney = base.refine((n) => n > 0, "The amount must be more than zero.");
/** An amount of zero or more (a tax amount, a limit, a debit or credit side). */
export const NonNegativeMoney = base.refine((n) => n >= 0, "The amount can't be negative.");

/** An amount as a whole number of ten-thousandths, the unit numeric(19,4) stores. Sums of these are exact where sums
 *  of floats are not (0.1 + 0.2), so an identity the database checks with = can be checked the same way here. */
export function toTenThousandths(n: number): number {
  return Math.round(n * 10_000);
}
