import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

/**
 * One password minimum (audit 2026-12-15): recovery, first-login set-password and team passwords required 8
 * characters while the invite and access-code sign-ups took 6, so a new account could start below the rule the rest
 * of the product enforces. Every screen that sets a password now asks for 8, and checks it in code, not only through
 * the browser's minLength.
 */
const root = join(process.cwd(), "src/app");
function files(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (n === "__tests__" || n === "node_modules") return [];
    return statSync(p).isDirectory() ? files(p) : p.endsWith(".tsx") ? [p] : [];
  });
}

describe("password minimum", () => {
  it("no screen asks for fewer than 8 characters", () => {
    const low = files(root).filter((f) => /minLength=\{[1-7]\}|at least [1-7] characters/i.test(readFileSync(f, "utf8")));
    expect(low).toEqual([]);
  });

  it("the three sign-up screens check 8 in code before creating the account", () => {
    for (const f of ["invite/[code]/page.tsx", "redeem/page.tsx", "login/page.tsx"]) {
      const s = readFileSync(join(root, f), "utf8");
      const check = s.indexOf("password.length < 8");
      expect(check).toBeGreaterThan(-1);
      expect(check).toBeLessThan(s.indexOf("supabase.auth.signUp("));
    }
  });
});
