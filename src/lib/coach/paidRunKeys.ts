import { createHash } from "node:crypto";

/**
 * Run-claim keys for paid AI runs whose screens could send a second press while the first was still running (sweep
 * 2026-12-26): the deal and account briefs, a deal's AI fields fill and playbook review, a call's why, a rep's why
 * patterns and the team training brief. The route holds (ai_run, key) while it pays (aiRunClaim.withAiRunClaim), so a
 * second press is a 409 `building` and never pays twice. once_claims keys hold ids and hashes only (never a customer's
 * words) and are limited to 200 characters (0567): a basis, which lists every call, is hashed. Pure.
 */
const hash = (s: string) => createHash("sha256").update(s).digest("hex");

/** One deal brief per deal and basis (the calls and versions it reads) at a time. */
export const dealBriefRunKey = (prospectId: string, basis: string): string => `deal_brief:${prospectId}:${hash(basis)}`;
/** One account brief per account and basis at a time. */
export const accountBriefRunKey = (accountId: string, basis: string): string => `account_brief:${accountId}:${hash(basis)}`;
/** One AI fields fill per deal at a time, whoever pressed it. */
export const aiFieldsRunKey = (prospectId: string): string => `ai_fields:${prospectId}`;
/** One playbook review per deal at a time, whoever pressed it. */
export const playbookRunKey = (prospectId: string): string => `deal_playbook:${prospectId}`;
/** One coach's read of a call's why per call and outcome at a time. */
export const sessionWhyRunKey = (sessionId: string, outcome: string): string => `session_why:${sessionId}:${hash(outcome)}`;
/** One build of a rep's why patterns at a time. */
export const whyPatternsRunKey = (agentId: string): string => `why_patterns:${agentId}`;
/** One team brief per company, window and scope at a time: the company-wide one, or one manager's tree. */
export const teamBriefRunKey = (companyId: string, periodDays: number, treeOf: string | null): string =>
  `team_brief:${companyId}:${periodDays}:${treeOf ?? "all"}`;
