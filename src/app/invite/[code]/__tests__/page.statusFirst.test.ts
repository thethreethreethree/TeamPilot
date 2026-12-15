import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// The invite page checks the link before it shows a sign-up form (2026-12-10): a used, cancelled or expired link
// used to surface only after an account was created, leaving that account in no company.
const src = readFileSync(join(__dirname, "..", "page.tsx"), "utf8");

describe("invite page — link status first", () => {
  it("reads the status before the session check that opens the sign-up form", () => {
    const status = src.indexOf("/api/team/accept?code=");
    const session = src.indexOf("supabase.auth.getUser()");
    expect(status).toBeGreaterThan(-1);
    expect(session).toBeGreaterThan(status);
  });

  it("an unusable link ends in the error phase with the status message", () => {
    expect(src).toMatch(/j\.status !== "valid"[\s\S]{0,120}setPhase\("error"\)/);
    expect(src).toContain("INVITE_STATUS_MESSAGE");
  });

  it("a usable link fills in the invited email (accept_invitation requires that address)", () => {
    expect(src).toMatch(/if \(j\.email\) setEmail\(j\.email\)/);
  });
});

describe("invite page — a sign-up that waits on email confirmation (audit 2026-12-15)", () => {
  it("keeps the code in this browser before saying 'check your email', so onboarding offers to join this team", () => {
    expect(src).toMatch(/if \(!data\.session\) \{[\s\S]{0,200}rememberPendingInvite\(code\);[\s\S]{0,80}Check your email/);
  });
  it("forgets it once the invitation is accepted", () => {
    expect(src).toMatch(/if \(!res\.ok\) throw new Error\(data\.error \?\? "Accept failed\."\);\s*clearPendingInvite\(\);/);
  });
});
