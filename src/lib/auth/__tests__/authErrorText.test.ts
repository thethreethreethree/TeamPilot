import { describe, it, expect } from "vitest";
import { authErrorText } from "../authErrorText";

/** Review 2026-12-15: public sign-in, reset and invitation pages showed the browser's or the provider's own words. */
describe("authErrorText", () => {
  it("a dropped connection reads as one plain sentence, whatever the browser called it", () => {
    for (const m of ["Failed to fetch", "Load failed", "NetworkError when attempting to fetch resource.", "fetch failed"]) {
      expect(authErrorText(new TypeError(m))).toBe("Couldn't reach the server. Check your connection and try again.");
    }
    const e = new Error("x");
    e.name = "AuthRetryableFetchError";
    expect(authErrorText(e)).toBe("Couldn't reach the server. Check your connection and try again.");
  });
  it("an expired link or session says what to do", () => {
    expect(authErrorText(new Error("Auth session missing!"))).toMatch(/expired. Request a new link/);
    expect(authErrorText(new Error("Invalid Refresh Token: Refresh Token Not Found"))).toMatch(/expired/);
  });
  it("a server's sentence is kept", () => {
    expect(authErrorText(new Error("Invalid login credentials"))).toBe("Invalid login credentials");
  });
  it("nothing readable falls back to the caller's words", () => {
    expect(authErrorText(null, "Couldn't check that code.")).toBe("Couldn't check that code.");
    expect(authErrorText(new Error(""))).toBe("Something went wrong. Please try again.");
    expect(authErrorText(new Error("INTERNAL_ERROR"))).toBe("Something went wrong. Please try again.");
    expect(authErrorText(new Error('{"code":500}'))).toBe("Something went wrong. Please try again.");
  });
});
