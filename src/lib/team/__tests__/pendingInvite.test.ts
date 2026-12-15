// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from "vitest";
import { rememberPendingInvite, readPendingInvite, clearPendingInvite } from "../pendingInvite";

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
