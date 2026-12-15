import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// A sign-up that waits on email confirmation leaves a flag (never the key) so onboarding points back here (2026-12-15).
const src = readFileSync(join(__dirname, "..", "page.tsx"), "utf8");

describe("redeem page — a sign-up that waits on email confirmation", () => {
  it("sets the pending flag before asking the person to confirm and return", () => {
    expect(src).toMatch(/if \(!signUpData\.session\) \{[\s\S]{0,300}rememberPendingRedeem\(\);[\s\S]{0,120}Check your email/);
  });
  it("clears it once the key is redeemed", () => {
    expect(src).toMatch(/if \(!res\.ok\) throw new Error\(data\.error \?\? "Redemption failed\."\);\s*clearPendingRedeem\(\);/);
  });
  it("never stores the key itself", () => {
    expect(src).not.toMatch(/localStorage\.setItem\([^)]*code/);
  });
});
