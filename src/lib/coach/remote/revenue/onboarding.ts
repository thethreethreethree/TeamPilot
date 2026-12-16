/**
 * Customer onboarding (0541; Gong gap C-CS-08 "customer success uses: onboarding"; founder picker 2026-12-16).
 * THE RULES, stated so they can be checked, in ONE place every reader consumes (§2.2):
 *   · a customer is an account with at least one won deal (churnRisk.ts's rule);
 *   · the steps are the company's list (onboarding_step_list_current), else DEFAULT_ONBOARDING_STEPS;
 *   · a step is named by its text, trimmed and case ignored; the latest mark for a step decides (done or not);
 *   · status: "none" (not a customer) · "complete" (every step done) · "stalled" (a customer with a step left and
 *     nothing marked done for STALL_DAYS since the later of its last done mark and its won date) · "onboarding".
 *     With neither a done mark nor a won date there is no clock to measure from, so it reads "onboarding", never a
 *     guessed "stalled".
 */
export const DEFAULT_ONBOARDING_STEPS = ["Kickoff call", "Set up", "First value", "Live"] as const;
export const STALL_DAYS = 14;
const DAY_MS = 86_400_000;

export type OnboardingMark = { step: string; done: boolean; created_at: string };
export type OnboardingStep = { name: string; done: boolean; at: string | null };
export type OnboardingProgress = { steps: OnboardingStep[]; done: number; total: number; lastDoneAt: string | null };
export type OnboardingStatus = "none" | "onboarding" | "stalled" | "complete";

export const stepKey = (name: string): string => name.trim().toLowerCase();

/** The company's steps: a valid stored list, else the default. */
export function stepsOf(stored: unknown): string[] {
  if (!Array.isArray(stored)) return [...DEFAULT_ONBOARDING_STEPS];
  const names = stored.filter((s): s is string => typeof s === "string" && s.trim().length > 0).map((s) => s.trim());
  return names.length ? names : [...DEFAULT_ONBOARDING_STEPS];
}

/** Each step's state from the account's marks (any order; the newest per step decides). Pure. */
export function onboardingProgress(steps: string[], marks: OnboardingMark[]): OnboardingProgress {
  const latest = new Map<string, OnboardingMark>();
  for (const m of marks) {
    const k = stepKey(m.step);
    const had = latest.get(k);
    if (!had || m.created_at >= had.created_at) latest.set(k, m);
  }
  const out = steps.map((name) => {
    const m = latest.get(stepKey(name));
    return { name, done: !!m?.done, at: m?.done ? m.created_at : null };
  });
  const doneAts = out.map((s) => s.at).filter((x): x is string => !!x).sort();
  return { steps: out, done: out.filter((s) => s.done).length, total: out.length, lastDoneAt: doneAts.at(-1) ?? null };
}

/** The won date of a customer: the latest close date among its won deals (a date or a timestamp), else null. */
export function wonAtOf(deals: Array<{ status: string; close_date?: string | null }>): string | null {
  const ds = deals.filter((d) => d.status === "won" && d.close_date).map((d) => String(d.close_date)).sort();
  return ds.at(-1) ?? null;
}

/** The account's onboarding status. Pure; `now` in ms. */
export function onboardingStatus(a: { wonDeals: number; wonAt: string | null; progress: OnboardingProgress }, now = Date.now()): OnboardingStatus {
  if (a.wonDeals <= 0) return "none";
  if (a.progress.total > 0 && a.progress.done >= a.progress.total) return "complete";
  const clocks = [a.progress.lastDoneAt, a.wonAt].filter((x): x is string => !!x).map((x) => Date.parse(x.length === 10 ? `${x}T00:00:00Z` : x)).filter((t) => Number.isFinite(t));
  if (!clocks.length) return "onboarding";
  return now - Math.max(...clocks) > STALL_DAYS * DAY_MS ? "stalled" : "onboarding";
}

export const ONBOARDING_WORD: Record<OnboardingStatus, string> = { none: "", onboarding: "Onboarding", stalled: "Onboarding stalled", complete: "Onboarded" };
