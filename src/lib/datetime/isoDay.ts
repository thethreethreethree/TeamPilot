import { z } from "zod";
import { isRealDate } from "@/lib/schedule/constraints";

/**
 * A calendar day, "YYYY-MM-DD", that exists (audit 2026-12-15).
 *
 * The pattern alone let "2026-02-31" and "2026-13-01" through: JavaScript rolls 2026-02-31 over to March 3 without a
 * word, and Postgres refuses it, which a route answered as a 500. One schema for every day a route accepts, so the
 * caller gets a 400 that names the problem. Not "server-only": a client form may check a day the same way.
 */
export const IsoDaySchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use a date like 2026-11-01.")
  .refine(isRealDate, "That date doesn't exist. Use a date like 2026-11-01.");

/** The same check for a value read by hand (a query parameter). */
export const isRealDay = (s: unknown): s is string => typeof s === "string" && isRealDate(s);

/**
 * The latest calendar day any place on Earth is in right now: the UTC clock plus fourteen hours (UTC+14 is the
 * furthest-ahead zone). A device-sent day after this cannot be a real "today", so it is refused on write and ignored
 * on read (review 2026-12-20: one wrong-clock knock dated next year became the rep's "today" for a year).
 */
export function latestPossibleDay(now: Date = new Date()): string {
  return new Date(now.getTime() + 14 * 3_600_000).toISOString().slice(0, 10);
}

/** A device-sent "today": a real day that is not after {@link latestPossibleDay}. */
export const DeviceDaySchema = IsoDaySchema.refine(
  (d) => d <= latestPossibleDay(),
  "That date is in the future. Check the date on your phone.",
);
