import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { accountBriefRunKey, aiFieldsRunKey, dealBriefRunKey, playbookRunKey, sessionWhyRunKey, teamBriefRunKey, whyPatternsRunKey } from "../paidRunKeys";
import { BRIEF_PANEL_MAX_S } from "@/components/remote-sales/DealBrief";
import { AI_FIELDS_MAX_S } from "@/components/remote-sales/DealAiFields";
import { PLAYBOOK_MAX_S } from "@/components/remote-sales/DealPlaybook";
import { TEAM_BRIEF_MAX_S } from "@/components/sales-coach/TeamTrainingBriefPanel";
import { PATTERNS_MAX_S } from "@/lib/coach/v5/whyPatternsHold";
import { WHY_MAX_S } from "@/components/sessions/SessionDetailView";

/**
 * The run-claim keys of the paid runs fixed in sweep 2026-12-26. once_claims.key is limited to 200 characters (0567): a
 * longer key fails that check, claimOnce throws, and withAiRunClaim answers 503 to every press while stand-in claim
 * stores keep every other test green. So the longest key each can build is measured against the limit read from the
 * migration. And each screen holds a lost run for its route's maxDuration, so each screen's number is read against the
 * route's own.
 */
const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
const LIMIT = (() => {
  const m = /length\(key\) between 1 and (\d+)/.exec(read("supabase/migrations/0567_once_claims.sql"));
  if (!m) throw new Error("once_claims key limit not found in 0567");
  return Number(m[1]);
})();
const U = "ffffffff-ffff-ffff-ffff-ffffffffffff";
// The longest basis a brief can have: every call's id and version, as dealBrief.basisKey / accountBasisKey build it.
const longBasis = Array.from({ length: 500 }, (_, i) => `${String(i).padStart(8, "0")}-ffff-ffff-ffff-ffffffffffff:99999`).join(",") + ",health";

describe("paid run-claim keys stay within once_claims' key limit", () => {
  it("reads the limit from 0567 (200)", () => {
    expect(LIMIT).toBe(200);
  });
  it("the longest key of each fits", () => {
    const keys = [
      dealBriefRunKey(U, longBasis),
      accountBriefRunKey(U, longBasis),
      aiFieldsRunKey(U),
      playbookRunKey(U),
      sessionWhyRunKey(U, "o".repeat(5000)),
      whyPatternsRunKey(U),
      teamBriefRunKey(U, 365, U),
    ];
    for (const k of keys) expect(k.length).toBeLessThanOrEqual(LIMIT);
    expect(Math.max(...keys.map((k) => k.length))).toBe(accountBriefRunKey(U, longBasis).length);
  });
  it("holds ids and hashes only; another basis or outcome is another key", () => {
    expect(dealBriefRunKey(U, "s1:1")).toMatch(/^deal_brief:[0-9a-f-]{36}:[0-9a-f]{64}$/);
    expect(dealBriefRunKey(U, "s1:1")).not.toBe(dealBriefRunKey(U, "s1:2"));
    expect(sessionWhyRunKey(U, "sold")).not.toBe(sessionWhyRunKey(U, "no_sale"));
    expect(teamBriefRunKey(U, 7, null)).toBe(`team_brief:${U}:7:all`);
  });
});

describe("each screen holds a lost run for its route's maxDuration", () => {
  const routeMax = (p: string) => {
    const m = /export const maxDuration = (\d+);/.exec(read(p));
    if (!m) throw new Error(`no maxDuration in ${p}`);
    return Number(m[1]);
  };
  it.each([
    ["src/app/api/coach/remote/prospects/[pid]/brief/route.ts", BRIEF_PANEL_MAX_S],
    ["src/app/api/coach/remote/accounts/[aid]/brief/route.ts", BRIEF_PANEL_MAX_S],
    ["src/app/api/coach/remote/prospects/[pid]/ai-fields/route.ts", AI_FIELDS_MAX_S],
    ["src/app/api/coach/remote/prospects/[pid]/playbook/route.ts", PLAYBOOK_MAX_S],
    ["src/app/api/coach/sales-session/why-patterns/route.ts", PATTERNS_MAX_S],
    ["src/app/api/coach/sales-session/[id]/why/route.ts", WHY_MAX_S],
    ["src/app/api/coach/sales-session/team-training-brief/route.ts", TEAM_BRIEF_MAX_S],
  ])("%s", (route, screen) => {
    expect(screen).toBe(routeMax(route));
  });
});
