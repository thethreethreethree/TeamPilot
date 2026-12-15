import { VENDOR_COMPANY_ID } from "@/lib/crm/vendorCompanyId";

/**
 * Who may download the Eloguard extension (2026-12-15).
 *
 * The build in extension-eloguard/ is made for one client: its files name that client and its accounts. So it is not
 * for every signed-in company — another customer downloading it would read a different company's setup. Allowed:
 * ELOSTATE's own staff (who install it on the client's computers) and each company id listed in ELOGUARD_COMPANY_IDS
 * (comma-separated, set in the deployment's environment; see docs/ELOGUARD-MODULE.md). Anyone else is told plainly
 * that their company has no build yet. A generic build for every company is a separate decision.
 */
/**
 * The client this build was made for (founder, 2026-12-15): its company on elostate.com, created that day. Listed here
 * so the client's staff can download and connect without a change in the hosting dashboard, which no one could reach
 * from the build machine. An id is not a secret, and this one only names the company the build already belongs to.
 * ELOGUARD_COMPANY_IDS still adds any other company.
 */
export const ELOGUARD_CLIENT_COMPANY_IDS: readonly string[] = ["69038af9-d52f-4ac2-ba29-22adc624bbc0"];

export function eloguardAllowed(companyId: string | null | undefined, listed = process.env.ELOGUARD_COMPANY_IDS): boolean {
  if (!companyId) return false;
  if (companyId === VENDOR_COMPANY_ID) return true;
  if (ELOGUARD_CLIENT_COMPANY_IDS.includes(companyId.toLowerCase())) return true;
  return (listed ?? "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean)
    .includes(companyId.toLowerCase());
}

/** The sentence a company without a build is shown, on the page and from the route. */
export const NO_BUILD_TEXT =
  "Eloguard is set up for each company. Yours doesn't have a build yet — ask your ELOSTATE contact to set it up.";
