import { describe, expect, it } from "vitest";
import { eloguardAllowed } from "../access";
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
  it("refuses a caller with no company", () => {
    expect(eloguardAllowed(null, A)).toBe(false);
    expect(eloguardAllowed("", ",")).toBe(false);
  });
});
