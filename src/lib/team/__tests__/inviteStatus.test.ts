import { describe, it, expect } from "vitest";
import { inviteStatus, INVITE_STATUS_MESSAGE } from "../inviteStatus";

const now = new Date("2026-12-10T00:00:00Z");
const row = (o: Partial<{ accepted_at: string | null; revoked_at: string | null; expires_at: string }> = {}) => ({
  email: "rep@example.com",
  accepted_at: null,
  revoked_at: null,
  expires_at: "2026-12-20T00:00:00Z",
  ...o,
});

describe("inviteStatus — mirrors accept_invitation() (0114), in its order", () => {
  it("no row → not_found", () => expect(inviteStatus(null, now)).toBe("not_found"));
  it("open and in date → valid", () => expect(inviteStatus(row(), now)).toBe("valid"));
  it("accepted → accepted, even if also revoked or expired (the RPC checks accepted first)", () =>
    expect(inviteStatus(row({ accepted_at: "2026-12-01T00:00:00Z", revoked_at: "2026-12-02T00:00:00Z", expires_at: "2026-11-01T00:00:00Z" }), now)).toBe("accepted"));
  it("revoked → revoked, even if expired", () =>
    expect(inviteStatus(row({ revoked_at: "2026-12-02T00:00:00Z", expires_at: "2026-11-01T00:00:00Z" }), now)).toBe("revoked"));
  it("past expires_at → expired", () => expect(inviteStatus(row({ expires_at: "2026-12-09T23:59:59Z" }), now)).toBe("expired"));
  it("every unusable state has a message", () => {
    for (const k of ["not_found", "accepted", "revoked", "expired"] as const) expect(INVITE_STATUS_MESSAGE[k].length).toBeGreaterThan(20);
  });
});
