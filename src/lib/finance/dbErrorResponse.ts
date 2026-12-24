import { NextResponse } from "next/server";

/**
 * The answer a finance route gives when a database call it made was refused or failed (review 2026-12-14).
 *
 * Finance routes used to send `error.message` straight to the person with a 400 or 403. The finance functions' own
 * refusals are written for people ("Not authorized to pay bills", "Bill has no lines", raised as P0001 or 42501), but
 * the same line also passed on whatever else the database said: a timeout, a constraint or table name, an RLS policy
 * sentence. The CWE-209 gate in invariant-audit skips 4xx answers by design, so none of this was caught.
 *
 * Now:
 *  - P0001 (raise exception) and a 42501 raised by a finance rule: the message, at the route's own status;
 *  - a 42501 from row-level security, whose text names the table: a plain "no permission", 403;
 *  - a duplicate (23505): 409; a missing reference (23503): 400; a bad value (22xxx, 23502, 23514): 400;
 *  - anything else: logged with the route's label, and a plain retry message, 500.
 */
export type DbError = { code?: string | null; message: string; hint?: string | null };

const plain = (text: string, status: number) => NextResponse.json({ error: text }, { status });

/** Said when a posting meets an account that is missing or not this company's: on a new company, the ledger was never set up. */
export const FIN_ACCOUNT_MISSING =
  "A ledger account this needs is missing. If finance isn't set up yet, open Finance and set up the ledger, then try again.";

/**
 * A finance refusal in words for a person (supervisor 2026-12-24). The ledger's integrity triggers (0530 and earlier)
 * open their sentences with the table they guard ("fin_journal_entries: entry date … is outside its period …"), and one
 * names an account id or <NULL>: "fin_journal_lines: account <NULL> is not one of this company's accounts", which a new
 * company met on its first Receive because finance was never set up. The table prefix is dropped and that account
 * sentence is replaced; every other refusal keeps its own words.
 */
export function finRefusalText(said: string): string {
  if (/account \S+ is not one of this company's accounts/.test(said)) return FIN_ACCOUNT_MISSING;
  const rest = said.replace(/^fin_[a-z_]+:\s+/, "");
  return rest.charAt(0).toUpperCase() + rest.slice(1);
}

export function finDbError(error: DbError, status: number, label: string): NextResponse {
  const code = String(error.code ?? "");
  const said = error.message; // written by a finance function for the person; checked by code below before use
  if (code === "P0001") return plain(finRefusalText(said), status);
  if (code === "42501") {
    if (/row-level security/i.test(said)) return plain("You don't have permission to do that.", 403);
    return plain(finRefusalText(said), 403);
  }
  if (code === "23505") return plain("That already exists.", 409);
  if (code === "23503") return plain("That refers to something that no longer exists.", 400);
  if (code === "23502" || code === "23514" || code.startsWith("22")) return plain("One of the values isn't valid.", 400);
  console.error(`[finance] ${label} failed (${code || "no code"}): ${said}`);
  return plain("Couldn't complete that just now. Try again.", 500);
}

/**
 * An update or delete that touched no row (2026-12-15). Row-level security refuses an UPDATE or DELETE by filtering the
 * rows out — no error, nothing changed — so routes that branched only on `error` answered `{ ok: true }` to a person
 * without permission (a vendor marked 1099 that stayed unmarked). The row is either gone or not this person's to change;
 * neither is "done". Use with `.select("id")` on the write.
 */
export const FIN_NOTHING_CHANGED = "Nothing was changed — you don't have permission to change this, or it no longer exists.";
export function finNothingChanged(): NextResponse {
  return plain(FIN_NOTHING_CHANGED, 403);
}

