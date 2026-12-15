import { describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";

/**
 * No screen asks for a value with the browser's own prompt box (2026-12-15). window.prompt cannot label a field, check
 * an answer before it is sent, or hold two related answers on one form; usePromptDialog does all three in the
 * product's own dialog. Comments that mention prompt() are fine, and so is the install event's own prompt() method
 * (it takes no text).
 */
function grep(pattern: string): string[] {
  try {
    return execFileSync("git", ["grep", "-nE", pattern, "--", "src/**/*.tsx", "src/**/*.ts", ":!**/__tests__/**"], { encoding: "utf8" })
      .split("\n")
      .filter(Boolean);
  } catch {
    return []; // git grep exits 1 when nothing matches
  }
}

describe("no browser prompt or confirm box in the product", () => {
  it("every value is asked for in usePromptDialog", () => {
    const hits = grep("window\\.prompt\\(|[^.a-zA-Z_]prompt\\(\\s*[\"'`]").filter((l) => !/^\S+:\d+:\s*(\/\/|\*|\/\*)/.test(l));
    expect(hits).toEqual([]);
  });

  it("every yes/no question is asked in useConfirmDialog", () => {
    // Inside a customer's site the browser's box read "elostate.com says…"; in the app it could not say what survives.
    const hits = grep("window\\.confirm\\(|[^.a-zA-Z_]confirm\\(\\s*[\"'`]").filter((l) => !/^\S+:\d+:\s*(\/\/|\*|\/\*)/.test(l));
    expect(hits).toEqual([]);
  });

  it("the check still finds a prompt call", () => {
    // Guards the guard: the pattern must match the shapes that were removed.
    const re = /(window\.|[^.a-zA-Z_])prompt\(\s*["'`]/;
    expect(re.test(`  const p = window.prompt("Link URL", "https://")`)).toBe(true);
    expect(re.test(`  const r = prompt("Reason?")`)).toBe(true);
    expect(re.test(`  prompt(): Promise<void>;`)).toBe(false);
    const c = /(window\.|[^.a-zA-Z_])confirm\(\s*["'`]/;
    expect(c.test(`    if (!confirm("Remove this contact?")) return;`)).toBe(true);
    expect(c.test(`      window.confirm(\``)).toBe(true);
    expect(c.test(`    if (!(await confirm({ title: "Remove" }))) return;`)).toBe(false);
  });
});
