/** F1.5 - account lockout. Policy is D4, DECIDED 2026-11-22 (founder picker): 5 failures in 60 minutes lock for 60
 *  minutes (decisions.ts LOCKOUT_POLICY). evaluate() throws NotDecidedError only if that policy is ever unset. */
import { LOCKOUT_POLICY, NotDecidedError, type LockoutPolicy } from './decisions';

export interface Attempt { email: string; succeeded: boolean; at: Date }

export function lockoutState(
  attempts: Attempt[],
  now: Date,
  policy: LockoutPolicy,
): { locked: false } | { locked: true; until: Date } {
  const windowStart = now.getTime() - policy.windowMinutes * 60_000;
  const recent = attempts
    .filter((a) => a.at.getTime() >= windowStart && a.at.getTime() <= now.getTime())
    .sort((a, b) => a.at.getTime() - b.at.getTime());
  // Count failures since the last success inside the window.
  let failures: Attempt[] = [];
  for (const a of recent) failures = a.succeeded ? [] : [...failures, a];
  if (failures.length < policy.maxFailures) return { locked: false };
  const trigger = failures[policy.maxFailures - 1]!;
  const until = new Date(trigger.at.getTime() + policy.lockMinutes * 60_000);
  return until > now ? { locked: true, until } : { locked: false };
}

/** The attempts read reaches back one policy window: lockoutState ignores anything older, so a longer read only adds
 *  rows. Zero while D4 is unset (evaluate then throws before the rows matter). */
export function attemptsLookbackMs(policy: LockoutPolicy | 'NOT DECIDED' = LOCKOUT_POLICY): number {
  return policy === 'NOT DECIDED' ? 0 : policy.windowMinutes * 60_000;
}

/** At most this many attempts are read, newest first. Keeping the newest is what makes the cap safe: if they hold a
 *  success, the failures after it are counted exactly; if they are all failures there are far more than maxFailures. */
export const ATTEMPTS_READ_CAP = 500;

/** What the sign-in route calls. Throws NotDecidedError until D4 is decided. */
export function evaluate(attempts: Attempt[], now: Date) {
  if (LOCKOUT_POLICY === 'NOT DECIDED') {
    throw new NotDecidedError('D4 lockout policy', 'Sign-in keeps using Supabase limits only.');
  }
  return lockoutState(attempts, now, LOCKOUT_POLICY);
}
