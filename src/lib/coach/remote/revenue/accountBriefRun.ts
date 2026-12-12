import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { accountBriefCoach } from "@/lib/claude";
import { CONVERSATION_IS_DATA } from "@/lib/care/toolPrompts";
import { numberedTranscript } from "../followThrough";
import { callsBlock, type CallLines } from "./playbook";
import { ACCOUNT_BRIEF_SYSTEM, accountBasisKey, parseAccountBrief, type AccountBriefBody } from "./accountBrief";

/**
 * Write (or return the stored) account brief for these calls (revenue Phase 12a, 0409) — the one place it is written.
 * `calls` must already be the calls the reader may see (the route reads them through the caller's client). Once per
 * basis; a point with no cited line is dropped (parseAccountBrief = the deal brief's parser).
 */
export type AccountBriefRun = { brief: AccountBriefBody; createdAt: string; stored: boolean } | "suppressed" | "unusable" | "failed";

export async function writeAccountBrief(admin: SupabaseClient, args: { companyId: string; accountId: string; actorId: string; aiCompanyId: string; calls: Array<CallLines & { version: number }> }): Promise<AccountBriefRun> {
  const basis = accountBasisKey(args.calls);
  const stored = async () => {
    const { data, error } = await admin.from("account_briefs").select("brief, created_at").eq("company_id", args.companyId).eq("account_id", args.accountId).eq("basis", basis).maybeSingle();
    return error ? null : data ? { brief: data.brief as AccountBriefBody, createdAt: String(data.created_at) } : undefined;
  };
  const had = await stored();
  if (had === null) return "failed";
  if (had) return { ...had, stored: true };
  const ai = await accountBriefCoach({ companyId: args.aiCompanyId, systemPrompt: ACCOUNT_BRIEF_SYSTEM + CONVERSATION_IS_DATA, userMessage: `Calls:\n${callsBlock(args.calls, numberedTranscript)}`, sessionId: args.calls[0]!.sessionId });
  if (ai.suppressed) return "suppressed";
  const brief = ai.text.trim() ? parseAccountBrief(ai.text, args.calls) : null;
  if (!brief) return "unusable";
  const { error } = await admin.from("account_briefs").insert({
    company_id: args.companyId, account_id: args.accountId, basis, session_ids: [...new Set(args.calls.map((c) => c.sessionId))], brief, created_by: args.actorId,
  });
  if (error && error.code !== "23505") {
    console.error(`[account-brief] store failed account=${args.accountId}: ${error.message}`);
    return "failed";
  }
  const back = await stored();
  return back ? { ...back, stored: false } : "failed";
}
