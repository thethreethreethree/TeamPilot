import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchAllPagedInResult, fetchAllPagedResult } from "@/lib/supabase/paginate";
import { onboardingProgress, onboardingStatus, stepsOf, wonAtOf, type OnboardingMark, type OnboardingProgress, type OnboardingStatus } from "./onboarding";

/**
 * Reads for customer onboarding (0541), through the CALLER's client: the step list is the company's, and a mark is
 * read only on an account the caller can see (0541's policy follows accounts_select). Each read fails loud — a failed
 * read is never "no steps done" (it would show a customer as untouched, or a stalled one as on track).
 */
export class OnboardingReadError extends Error {}

/** The company's steps (the default when none is set). */
export async function loadOnboardingSteps(db: SupabaseClient): Promise<string[]> {
  const { data, error } = await db.from("onboarding_step_list_current").select("steps").maybeSingle();
  if (error) throw new OnboardingReadError(`steps: ${error.message}`);
  return stepsOf(data?.steps);
}

/** Every mark on these accounts, 100 ids a request; one list per account. */
export async function onboardingMarks(db: SupabaseClient, accountIds: string[]): Promise<Map<string, OnboardingMark[]>> {
  const out = new Map<string, OnboardingMark[]>();
  if (!accountIds.length) return out;
  const { data, error } = await fetchAllPagedInResult<OnboardingMark & { id: number; account_id: string }>(
    accountIds,
    (k, f, t) => db.from("account_onboarding_current").select("id, account_id, step, done, created_at").in("account_id", k).order("id").range(f, t),
    { label: "onboarding marks" },
  );
  if (error) throw new OnboardingReadError(`marks: ${error.message}`);
  for (const m of data ?? []) out.set(String(m.account_id), [...(out.get(String(m.account_id)) ?? []), { step: m.step, done: m.done, created_at: m.created_at }]);
  return out;
}

export type AccountOnboarding = { steps: OnboardingProgress["steps"]; done: number; total: number; status: OnboardingStatus };

/** One account's onboarding, its customer status from its own deals as the caller sees them. */
export async function accountOnboarding(db: SupabaseClient, accountId: string): Promise<AccountOnboarding> {
  const [steps, marks, deals] = await Promise.all([
    loadOnboardingSteps(db),
    onboardingMarks(db, [accountId]),
    // Every deal on the account, paged (review 2026-12-20): one read stopped at 1,000, so past that a won deal could be
    // left out and the account read as not yet a customer.
    fetchAllPagedResult<{ status: string; close_date: string | null }>(
      (f, t) => db.from("remote_prospects_current").select("status, close_date").eq("account_id", accountId).order("id").range(f, t),
      { label: "onboarding deals", maxRows: 50_000 },
    ),
  ]);
  if (deals.error) throw new OnboardingReadError(`deals: ${deals.error.message}`);
  const ds = (deals.data ?? []) as Array<{ status: string; close_date: string | null }>;
  const progress = onboardingProgress(steps, marks.get(accountId) ?? []);
  const status = onboardingStatus({ wonDeals: ds.filter((d) => d.status === "won").length, wonAt: wonAtOf(ds), progress });
  return { steps: progress.steps, done: progress.done, total: progress.total, status };
}
