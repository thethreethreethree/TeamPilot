import { releasePushOnSignOut } from "@/lib/notifications/releasePushOnSignOut";
import { resetCompanyDayCache } from "@/lib/finance/useCompanyDay";

/**
 * What this browser keeps for the signed-in person and must not hand to the next one (review 2026-12-15). These are
 * stored under fixed names, not per account, so on a shared computer the next person to sign in read the previous
 * person's half-written decision (its problem and their own thinking), their diagnosis run, a course draft, the
 * pending invite or access key flag, and their notifications read marker. Display preferences (theme, collapsed
 * panels, dismissed banners) stay: they belong to the computer more than the person and say nothing about anyone.
 * The browser-owner tag (BrowserOwner) stays too: it is how a different person signing in is noticed.
 */
export const PERSONAL_KEYS = [
  "execos.diagnosis.run.v1",
  "elostate.pendingInvite.v1",
  "elostate.pendingRedeem.v1",
  "elostate.notifications.last_read.v1",
] as const;
export const PERSONAL_PREFIXES = ["execos.dialogue.v1.", "teampilot:course-draft:"] as const;

export function clearPersonalBrowserData(): void {
  if (typeof window === "undefined") return;
  // The company day finance pages share is the signed-in person's company's; the next person may have another zone.
  resetCompanyDayCache();
  try {
    const ls = window.localStorage;
    const doomed: string[] = [...PERSONAL_KEYS];
    for (let i = 0; i < ls.length; i++) {
      const k = ls.key(i);
      if (k && PERSONAL_PREFIXES.some((p) => k.startsWith(p))) doomed.push(k);
    }
    for (const k of doomed) ls.removeItem(k);
  } catch {
    /* storage disabled — nothing kept, nothing to clear */
  }
  try {
    // This tab's working state (chat and role-play drafts) ends with the session too.
    window.sessionStorage.clear();
  } catch {
    /* ignore */
  }
}

/** Run before every sign-out: let go of this browser's push subscription, then clear what is the person's own. */
export async function prepareSignOut(): Promise<void> {
  await releasePushOnSignOut();
  clearPersonalBrowserData();
}
