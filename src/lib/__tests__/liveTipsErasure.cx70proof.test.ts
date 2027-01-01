import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Cross-exam round 70 (commit 280824c65, 0614 live_tips). erasureCoverage.test.ts excuses live_tips from legal erasure
 * as "a person's own words ... like comments". Comments are NOT kept: 0501 (founder picker 2026-12-13, "Delete them")
 * made rss_erase_sessions delete recording_comments on the erased calls because a manager's free text about the call
 * can quote the customer ("at 7:22 she said her husband…"), and call_notes are deleted too. A live tip is the same
 * shape — a manager's free text about the call, written while hearing the customer ("She said her number is …, ask
 * her husband") — so an erased call keeps the customer's details in live_tips, readable by the rep and managers.
 */
const DIR = join(process.cwd(), "supabase/migrations");
const sql = readdirSync(DIR).filter((f) => f.endsWith(".sql")).sort().map((f) => readFileSync(join(DIR, f), "utf8"));
function latestEraseBody(): string {
  let body = "";
  for (const s of sql) {
    const i = s.indexOf("create or replace function public.rss_erase_sessions");
    if (i >= 0) body = s.slice(i, s.indexOf("$$;", i));
  }
  return body;
}

describe("cross-exam round 70: live tips follow the comment rule (0501)", () => {
  it("the comparison the exclusion rests on: comments and call notes on an erased call are deleted", () => {
    const body = latestEraseBody();
    expect(body).toMatch(/delete from recording_comments/);
    expect(body).toMatch(/delete from call_notes/);
  });
  it("so the latest rss_erase_sessions also deletes the erased calls' live tips", () => {
    expect(latestEraseBody()).toMatch(/\blive_tips\b/);
  });
});
