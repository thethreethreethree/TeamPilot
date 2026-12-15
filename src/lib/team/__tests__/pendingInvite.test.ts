// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from "vitest";
import { rememberPendingInvite, readPendingInvite, clearPendingInvite, rememberPendingRedeem, hasPendingRedeem, clearPendingRedeem } from "../pendingInvite";

beforeEach(() => window.localStorage.clear());

describe("pending invitation (this browser, one week)", () => {
  it("keeps the code until it is cleared", () => {
    rememberPendingInvite("ABC123", 1_000);
    expect(readPendingInvite(2_000)).toBe("ABC123");
    clearPendingInvite();
    expect(readPendingInvite(2_000)).toBeNull();
  });

  it("forgets it after a week", () => {
    rememberPendingInvite("ABC123", 0);
    expect(readPendingInvite(7 * 86_400_000 - 1)).toBe("ABC123");
    expect(readPendingInvite(7 * 86_400_000 + 1)).toBeNull();
  });

  it("anything else stored there reads as nothing", () => {
    for (const v of ["null", "{nope", '{"code":5,"at":1}', '{"code":"  ","at":1}', '{"code":"x"}']) {
      window.localStorage.setItem("elostate.pendingInvite.v1", v);
      expect(readPendingInvite(2)).toBeNull();
    }
  });
});

describe("pending access-key redemption (a flag only, never the key)", () => {
  it("is set, read and cleared, and lapses after a week", () => {
    rememberPendingRedeem(1_000);
    expect(hasPendingRedeem(2_000)).toBe(true);
    expect(hasPendingRedeem(1_000 + 7 * 86_400_000 + 1)).toBe(false);
    clearPendingRedeem();
    expect(hasPendingRedeem(2_000)).toBe(false);
  });
  it("stores no key", () => {
    rememberPendingRedeem(5);
    expect(window.localStorage.getItem("elostate.pendingRedeem.v1")).toBe("5");
  });
});
