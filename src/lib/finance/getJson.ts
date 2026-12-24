/**
 * GET a finance API route's JSON — or throw.
 *
 * Finance pages read their data with `fetch(url).then((r) => r.json())` and then `x.bills ?? []`, so an error answer
 * became an empty list on screen: "no bills", "no invoices" — as if nothing were owed (founder decision 2026-11-23:
 * fix all 14 routes and their pages). The routes now answer a failed read with a non-OK status; this treats that, or
 * an `{ error }` body, as a failure, so the page's load lands in its catch and shows "Couldn't load".
 */
/**
 * A failed read that the route explained in its own sentence ("You do not have access to this."). Only this kind of
 * failure is shown on screen as the reason; a bare status or a dropped connection stays generic (cross-exam 2026-12-24:
 * a refused refresh showed "the last refresh did not finish" and hid the route's reason).
 */
export class ServerSaid extends Error {}

// The signed-out decision lives in lib/http so jsonNamingRefusal and getJson share it; re-exported for the pages.
import { isSignedOut, SIGNED_OUT } from "@/lib/http/signedOut";
export { isSignedOut, SIGNED_OUT };

// Untyped by default, exactly as the `r.json()` it replaces was — pages keep their own types downstream.
// `init` is passed on only when given (a caller that must never read a cached answer passes { cache: "no-store" }).
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function getJson<T = any>(url: string, init?: RequestInit): Promise<T> {
  const r = await (init ? fetch(url, init) : fetch(url));
  const body = (await r.json().catch(() => null)) as (T & { error?: unknown }) | null;
  if (!r.ok || !body || (typeof body === "object" && "error" in body && body.error)) {
    if (isSignedOut(r.status, body)) throw new ServerSaid(SIGNED_OUT);
    if (typeof body?.error === "string") throw new ServerSaid(body.error);
    throw new Error(`${url} answered ${r.status}`);
  }
  return body;
}
