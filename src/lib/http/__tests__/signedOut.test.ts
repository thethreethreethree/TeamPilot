import { describe, it, expect } from "vitest";
import { isSignedOut, namingSignedOut, signInAgainLink, SIGNED_OUT, SIGN_IN_UNVERIFIED } from "../signedOut";
import { MFA_REQUIRED_MESSAGE } from "@/lib/auth/mfa";

/** The one signed-out decision, and where a refused line sends the person (supervisor rounds 6 and 7, 2026-12-24). */
describe("isSignedOut / namingSignedOut", () => {
  it("a 401 is signed out unless it is the MFA step; other statuses never are", () => {
    expect(isSignedOut(401, { error: "Not authenticated." })).toBe(true);
    expect(isSignedOut(401, null)).toBe(true);
    expect(isSignedOut(401, { error: MFA_REQUIRED_MESSAGE, mfa: true })).toBe(false);
    expect(isSignedOut(403, { error: "No." })).toBe(false);
    // The middleware's "couldn't be verified" may be a passing failure, so it keeps its own sentence (supervisor round 7).
    expect(isSignedOut(401, { error: "Your sign-in couldn't be verified. Sign in again.", unverified: true })).toBe(false);
    expect(namingSignedOut(401, { error: "Not authenticated.", x: 1 })).toEqual({ error: SIGNED_OUT, x: 1 });
    const other = { error: "No." };
    expect(namingSignedOut(403, other)).toBe(other);
  });
});

describe("signInAgainLink", () => {
  it("signed out: Sign in, returning to this page; the Sales Coach area uses its own sign-in", () => {
    expect(signInAgainLink(`Could not load inventory: ${SIGNED_OUT}`, "/dashboard/finance/inventory", "?y=1")).toEqual({
      label: "Sign in",
      href: "/login?next=%2Fdashboard%2Ffinance%2Finventory%3Fy%3D1",
    });
    expect(signInAgainLink(SIGNED_OUT, "/dashboard/sales-coach/calls")?.href).toBe("/sales-coach/login?next=%2Fdashboard%2Fsales-coach%2Fcalls");
  });

  it("a banner that adds the kept-figures clause still finds the sentence", () => {
    const banner = `${SIGNED_OUT.replace(/\.$/, "")}. What is shown is from the last load and may be out of date.`;
    expect(signInAgainLink(banner, "/dashboard/finance/cards")?.label).toBe("Sign in");
  });

  it("owing the code: the code screen, returning to this page", () => {
    expect(signInAgainLink(`Could not load: ${MFA_REQUIRED_MESSAGE}`, "/dashboard/finance/ap")).toEqual({
      label: "Enter the code",
      href: "/login/verify?next=%2Fdashboard%2Ffinance%2Fap",
    });
  });

  it("couldn't be verified: Sign in as well, which bounces a sign-in that is in fact fine straight back (round 9)", () => {
    expect(signInAgainLink(`Could not load inventory: ${SIGN_IN_UNVERIFIED}`, "/dashboard/finance/inventory")).toEqual({
      label: "Sign in",
      href: "/login?next=%2Fdashboard%2Ffinance%2Finventory",
    });
    expect(isSignedOut(401, { error: SIGN_IN_UNVERIFIED, unverified: true })).toBe(false);
  });

  it("any other failure: none, so the line keeps Try again", () => {
    expect(signInAgainLink("Could not load inventory: You do not have access to this.", "/dashboard/finance/inventory")).toBeNull();
    expect(signInAgainLink("Could not load inventory.", "/dashboard/finance/inventory")).toBeNull();
  });
});
