import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * §3.1.1 (0409): an account brief quotes the customer, so each erasure path deletes it — the latest definitions of
 * rss_erase_sessions (by the calls it read), rss_erase_prospects (by the deals' calls) and rss_erase_contacts (by the
 * erased accounts). Read from the newest migration that defines each function.
 */
const dir = join(process.cwd(), "supabase/migrations");
const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
function latest(fn: string): string {
  let body = "";
  for (const f of files) {
    const s = readFileSync(join(dir, f), "utf8");
    const i = s.indexOf(`create or replace function public.${fn}(`);
    if (i >= 0) body = s.slice(i, s.indexOf("end $$;", i));
  }
  return body;
}
describe("account briefs are erased", () => {
  it("with an erased call, an erased deal's calls, an erased account", () => {
    expect(latest("rss_erase_sessions")).toMatch(/delete from account_briefs where company_id = p_company and session_ids && p_sessions/);
    expect(latest("rss_erase_prospects")).toMatch(/delete from account_briefs where company_id = p_company\s+and session_ids && coalesce\(\(select array_agg\(session_id\) from remote_prospect_calls where prospect_id = any \(ids\)\)/);
    expect(latest("rss_erase_contacts")).toMatch(/delete from account_briefs where company_id = p_company and account_id = any \(aids\)/);
  });
});
