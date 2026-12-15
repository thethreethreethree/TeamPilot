import { describe, expect, it } from "vitest";
import { ELOGUARD_CLIENT_COMPANY_IDS, eloguardAllowed } from "../access";
import { VENDOR_COMPANY_ID } from "@/lib/crm/vendorCompanyId";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";

describe("eloguardAllowed", () => {
  it("lets ELOSTATE's own staff download, with no list set", () => {
    expect(eloguardAllowed(VENDOR_COMPANY_ID, undefined)).toBe(true);
  });
  it("lets a listed company download, spaces and case aside", () => {
    expect(eloguardAllowed(A, ` ${A.toUpperCase()} , ${B}`)).toBe(true);
    expect(eloguardAllowed(B, `${A},${B}`)).toBe(true);
  });
  it("refuses a company that isn't listed, and everyone when nothing is listed", () => {
    expect(eloguardAllowed(B, A)).toBe(false);
    expect(eloguardAllowed(A, "")).toBe(false);
    expect(eloguardAllowed(A, undefined)).toBe(false);
  });
  it("lets the client the build was made for download with no list set, and no one else (2026-12-15)", () => {
    const client = ELOGUARD_CLIENT_COMPANY_IDS[0]!;
    expect(eloguardAllowed(client, undefined)).toBe(true);
    expect(eloguardAllowed(client.toUpperCase(), "")).toBe(true);
    expect(eloguardAllowed(A, undefined)).toBe(false);
    expect(ELOGUARD_CLIENT_COMPANY_IDS).toEqual(["69038af9-d52f-4ac2-ba29-22adc624bbc0"]);
  });
  it("refuses a caller with no company", () => {
    expect(eloguardAllowed(null, A)).toBe(false);
    expect(eloguardAllowed("", ",")).toBe(false);
  });
});
