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

describe("no window.prompt in the product", () => {
  it("every value is asked for in usePromptDialog", () => {
    const hits = grep("(window\\.|[^.a-zA-Z_])prompt\\(\\s*[\"'`]").filter((l) => !/^\S+:\d+:\s*(\/\/|\*|\/\*)/.test(l));
    expect(hits).toEqual([]);
  });

  it("the check still finds a prompt call", () => {
    // Guards the guard: the pattern must match the shapes that were removed.
    const re = /(window\.|[^.a-zA-Z_])prompt\(\s*["'`]/;
    expect(re.test(`  const p = window.prompt("Link URL", "https://")`)).toBe(true);
    expect(re.test(`  const r = prompt("Reason?")`)).toBe(true);
    expect(re.test(`  prompt(): Promise<void>;`)).toBe(false);
  });
});
