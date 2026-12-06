import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * 0443: a contact is readable through a call only while they are ON it (the latest call_contacts row for the pair is
 * linked). A contact taken off a call — by mistake, or answered "Not them" on E33's suggestion — must not stay open to
 * everyone who can see that call. The LATEST migration that creates contacts_select is read, so a later rewrite that
 * goes back to "any row ever" fails here. Executed proof: rolled-back production probe in
 * docs/tbc/2026-12-06-contacts-0443-current-call-link (taken off: visible before, hidden after; back on: visible).
 */
const dir = join(process.cwd(), "supabase/migrations");
const latest = readdirSync(dir)
  .filter((f) => f.endsWith(".sql") && /create policy contacts_select on public\.contacts/.test(readFileSync(join(dir, f), "utf8")))
  .sort()
  .at(-1)!;
const sql = readFileSync(join(dir, latest), "utf8");
const policy = sql.slice(sql.lastIndexOf("create policy contacts_select"));
const callBranch = policy.slice(policy.indexOf("from call_contacts cc"));

describe("contacts are readable through a call only while on it (0443)", () => {
  it("allowed: the call branch needs a linked row with no newer row for the same call and contact", () => {
    expect(latest >= "0443").toBe(true);
    expect(callBranch).toMatch(/cc\.linked/);
    expect(callBranch).toMatch(/not exists \(select 1 from call_contacts n\s+where n\.session_id = cc\.session_id and n\.contact_id = cc\.contact_id and n\.id > cc\.id\)/);
  });
  it("refused: the call branch is not 'any row ever' for the contact", () => {
    expect(policy).not.toMatch(/exists \(select 1 from call_contacts cc where cc\.contact_id = contacts\.id\)\)/);
  });
});
