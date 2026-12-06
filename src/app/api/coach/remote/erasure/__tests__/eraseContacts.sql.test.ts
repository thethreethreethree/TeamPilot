import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * §3.1.1 point 2 ("that customer's personal data and nothing else"), 0442. rss_erase_sessions blanks the contacts on
 * the erased calls; a contact taken off a call (an appended linked=false row, call_contacts_current) was not on it and
 * must keep their details. The LATEST definition of the function is read, so a later migration that redefines it
 * (each one copies the whole body) and drops the rule fails here. Executed proof: the rolled-back production probe in
 * docs/tbc/2026-12-06-erasure-0442-current-call-contacts (before 2 renamed, after 1).
 */
const dir = join(process.cwd(), "supabase/migrations");
const latest = readdirSync(dir)
  .filter((f) => f.endsWith(".sql") && /create or replace function public\.rss_erase_sessions\(/.test(readFileSync(join(dir, f), "utf8")))
  .sort()
  .at(-1)!;
const body = readFileSync(join(dir, latest), "utf8");
const gather = body.split("\n").find((l) => /into contact_ids/.test(l)) ?? "";

describe("erasure renames only contacts still on the call (0442)", () => {
  it("allowed: the contacts gathered are the current links, linked only", () => {
    expect(latest >= "0442").toBe(true);
    expect(gather).toMatch(/from call_contacts_current\b/);
    expect(gather).toMatch(/\band linked\s*;/);
  });
  it("refused: reading raw call_contacts (every row ever, taken-off included) is not the rule", () => {
    expect(gather).not.toMatch(/from call_contacts\s+where/);
  });
});
