import { releasePushOnSignOut } from "@/lib/notifications/releasePushOnSignOut";
import { resetCompanyDayCache } from "@/lib/finance/useCompanyDay";
import { forgetUnconfirmedReplies } from "@/lib/care/unconfirmedReply";
import { createClient, supabaseEnabled } from "@/lib/supabase/client";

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

/** BrowserOwner's tag, in localStorage for the browser and in sessionStorage for each tab. */
export const BROWSER_OWNER_KEY = "elostate.browserOwner.v1";

export function clearPersonalBrowserData(): void {
  if (typeof window === "undefined") return;
  // The company day finance pages share is the signed-in person's company's; the next person may have another zone.
  resetCompanyDayCache();
  // Replies kept in memory because this tab's storage refused them (unconfirmedReply) end with the session too.
  forgetUnconfirmedReplies();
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
    // This tab's working state (chat and role-play drafts) ends with the session too. Its owner tag stays (cross-exam
    // round 11): without it, anything this tab keeps after the clear (a refused send kept again while the sign-out is
    // still on its way) had no owner, and an untagged tab is read as fresh, so it would reach the next person.
    const tabOwner = window.sessionStorage.getItem(BROWSER_OWNER_KEY);
    window.sessionStorage.clear();
    if (tabOwner !== null) window.sessionStorage.setItem(BROWSER_OWNER_KEY, tabOwner);
  } catch {
    /* ignore */
  }
}

/**
 * A sign-out the person chose, as opposed to a session that ended (supervisor round 11, 2026-12-24). Supabase tells every
 * tab "signed out" either way: when one tab's check finds a session ended elsewhere and removes it, the others hear the
 * same event. A chosen sign-out sends every tab to a bare sign-in at once; an ended session lets a tab keep what was
 * typed (SessionWatch). The mark names nobody. It lasts until the next sign-in clears it (cross-exam round 13,
 * 2026-12-24): a minute missed a background tab that heard late, and left the mark standing for whoever signed in next.
 * Twelve hours is only the ceiling for a mark no sign-in ever cleared.
 */
const SIGN_OUT_MARK = "elostate.signOutChosenAt.v1";
const SIGN_OUT_FRESH_MS = 12 * 60 * 60 * 1000;
/**
 * When the session being signed out began, by the server's clock (cross-exam round 16). A later sign-in is recognized by
 * comparing two server times. Comparing a server sign-in time with this browser's clock failed both ways: a fast clock
 * kept the mark past the next sign-in, so a session that later ended threw away what was typed; a slow one cleared it
 * for a page that opened while the sign-out was on its way. This browser's clock is kept only for the twelve hours.
 */
const SIGN_OUT_FROM = "elostate.signOutChosenFrom.v1";
export function markChosenSignOut(sessionSignedInAt: string | null = null): void {
  try {
    window.localStorage.setItem(SIGN_OUT_MARK, String(Date.now()));
    if (sessionSignedInAt && Number.isFinite(Date.parse(sessionSignedInAt))) window.localStorage.setItem(SIGN_OUT_FROM, sessionSignedInAt);
    else window.localStorage.removeItem(SIGN_OUT_FROM);
  } catch {
    /* storage disabled: other tabs treat it as an ended session, which keeps what they had typed */
  }
}
/**
 * Someone signed in after the sign-out was chosen: it says nothing about this session (cross-exam and supervisor round
 * 13). Keyed on when the session began, not on a page opening or a SIGNED_IN event: a page can open, and supabase-js can
 * say SIGNED_IN when a tab comes back into view, while a chosen sign-out is still on its way, and either would have
 * cleared the mark for the tabs that had not heard yet.
 */
export function clearChosenSignOutBefore(signedInAt: string | null | undefined): void {
  try {
    const raw = window.localStorage.getItem(SIGN_OUT_MARK);
    if (raw === null) return;
    // The ended session's own server time when there is one; this browser's clock only for a mark made without it.
    const fromRaw = window.localStorage.getItem(SIGN_OUT_FROM);
    const from = fromRaw ? Date.parse(fromRaw) : NaN;
    const after = Number.isFinite(from) ? from : Number(raw);
    const signedIn = signedInAt ? Date.parse(signedInAt) : NaN;
    if (Number.isFinite(after) && Number.isFinite(signedIn) && signedIn > after) {
      window.localStorage.removeItem(SIGN_OUT_MARK);
      window.localStorage.removeItem(SIGN_OUT_FROM);
    }
  } catch {
    /* storage disabled: there is no mark to clear */
  }
}
export function signOutWasChosen(now = Date.now()): boolean {
  try {
    const at = Number(window.localStorage.getItem(SIGN_OUT_MARK));
    return Number.isFinite(at) && at > 0 && now - at >= 0 && now - at < SIGN_OUT_FRESH_MS;
  } catch {
    return false;
  }
}

/** When this browser's session began, by the server's clock: read from the stored session, with no request. */
async function sessionSignedInAt(): Promise<string | null> {
  if (!supabaseEnabled) return null;
  try {
    const { data } = await createClient().auth.getSession();
    return data.session?.user?.last_sign_in_at ?? null;
  } catch {
    return null;
  }
}

/** Run before every sign-out: mark it as chosen, let go of this browser's push subscription, then clear what is the person's own. */
export async function prepareSignOut(): Promise<void> {
  markChosenSignOut(await sessionSignedInAt());
  await releasePushOnSignOut();
  clearPersonalBrowserData();
}
