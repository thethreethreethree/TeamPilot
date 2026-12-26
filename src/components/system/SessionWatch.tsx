"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { isSignedOut } from "@/lib/http/signedOut";
import { decideAuthRedirect } from "@/lib/auth/routeGuard";
import { clearChosenSignOutBefore, signOutWasChosen } from "@/lib/auth/prepareSignOut";
import { hasUnsentTyping, trackTyping } from "@/lib/ui/unsentTyping";

/** Where a tab goes when its session ends: the branded Sales Coach sign-in from that area, the main one otherwise. */
export function signInPathFor(path: string): string {
  return path.startsWith("/dashboard/sales-coach") ? "/sales-coach/login" : "/login";
}

/**
 * A signed-in tab follows the browser's session (review 2026-12-15). Signing out in one tab left every other open tab
 * showing the previous person's screen until someone clicked; on a shared device that is the next person reading it.
 * Supabase tells every tab of a sign-out or a new sign-in. A sign-out the person chose (prepareSignOut marks it) sends
 * this tab to a bare sign-in at once, no ?next=: the next person should not land on the previous person's page. A
 * session that ended (signed out everywhere, a password change, a removed person, or another tab's check finding that)
 * comes back to this page after sign-in, and a page with something typed on it stays with a notice until then.
 * Someone else signing in reloads this tab as them; the same person signing in again, confirmed with the auth server,
 * lifts the notice.
 */
export function SessionWatch({ userId, signedInAt = null }: { userId: string | null; signedInAt?: string | null }) {
  // The check below asks Supabase whether the session is alive; a session it finds gone is removed, which signs this
  // tab out and fires SIGNED_OUT mid-check. That sign-out is the check's own finding, so the check makes the one move.
  const checkingRef = useRef(false);
  const signedOutMidCheckRef = useRef(false);
  // Where to sign in, when the tab stayed because something was typed here (see leave()).
  const [held, setHeld] = useState<string | null>(null);
  const heldRef = useRef(false);
  // The tab has already been sent to sign-in, or held: a later ended-session event makes no second move.
  const leftRef = useRef(false);
  // What was typed on this page is one shared record (unsentTyping), also read by VersionWatcher before it reloads.

  // Text typed and not yet sent stays on screen (supervisor round 10, 2026-12-24): leaving at once threw away a
  // half-written chat message, a reply on the phone screen, a half-filled form. The page stays with a notice and a
  // Sign in link back here, so the person can copy what they wrote first; before the check below the screen stayed up
  // until the token ran out. With nothing typed on this page, the tab leaves as before.
  const leave = useCallback(() => {
    leftRef.current = true;
    const { pathname, search } = window.location;
    // Chosen, however this tab found out (its own check, or an event heard late): a bare sign-in, held or not.
    if (signOutWasChosen()) {
      window.location.replace(signInPathFor(pathname));
      return;
    }
    const to = decideAuthRedirect({ hasUser: false, path: pathname, search }) ?? signInPathFor(pathname);
    if (hasUnsentTyping()) {
      heldRef.current = true;
      setHeld(to);
    } else window.location.replace(to);
  }, []);

  // A sign-in after a chosen sign-out spends it: the next person must not inherit it (clearChosenSignOutBefore).
  useEffect(() => {
    if (userId) clearChosenSignOutBefore(signedInAt);
  }, [userId, signedInAt]);

  useEffect(() => {
    if (!userId) return;
    return trackTyping();
  }, [userId]);

  useEffect(() => {
    if (!userId) return;
    let sub: { unsubscribe: () => void } | null = null;
    try {
      sub = createClient().auth.onAuthStateChange((event, session) => {
        if (event === "SIGNED_OUT") {
          // Chosen: every tab goes, held or not; the held screen is the previous person's.
          if (signOutWasChosen()) window.location.replace(signInPathFor(window.location.pathname));
          else if (leftRef.current) return;
          else if (checkingRef.current) signedOutMidCheckRef.current = true;
          else leave();
        } else if (event === "SIGNED_IN" && session?.user?.id && session.user.id !== userId) window.location.reload();
        else if (event === "SIGNED_IN" && session?.user?.id === userId) {
          clearChosenSignOutBefore(session.user.last_sign_in_at);
          if (!heldRef.current) return;
          // Signed in again in another tab: this one carries on where it was, typed text and all. supabase-js also says
          // SIGNED_IN when a tab comes back into view holding a token the server has refused (cross-exam round 13), so
          // the notice lifts only once the auth server confirms the session.
          void createClient()
            .auth.getUser()
            .then(({ data }) => {
              if (data?.user?.id !== userId || !heldRef.current) return;
              heldRef.current = false;
              leftRef.current = false;
              setHeld(null);
            })
            .catch(() => {
              /* not confirmed: the notice stays */
            });
        }
      }).data.subscription;
    } catch {
      /* no browser client (unconfigured env): nothing to follow */
    }
    return () => sub?.unsubscribe();
  }, [userId, leave]);

  // A session ended somewhere else is not seen by this tab until its access token runs out, so every read answers 401
  // while the screen offers Try again (supervisor round 9, 2026-12-24: about 33 failure lines read with plain fetch and
  // never learn they were signed out). This tab's own API answers are watched: a signed-out 401 (not the MFA step, not
  // "couldn't be verified": isSignedOut) asks the auth server once whether the session is alive, and only a definite no
  // sends the tab to sign-in, or holds it (leave()). A dropped connection or any other answer leaves the tab where it is.
  // This sign-in comes back here (review round 9, 2026-12-24): the session that ended was this person's own, and the
  // page they return to is checked again for whoever signs in. A different person signing in clears what the previous
  // one kept in this browser (BrowserOwner), so a kept reply draft never reaches them.
  useEffect(() => {
    if (!userId || typeof window === "undefined" || typeof window.fetch !== "function") return;
    const original = window.fetch;
    const confirm = async () => {
      if (checkingRef.current || leftRef.current) return;
      checkingRef.current = true;
      try {
        const { data, error } = await createClient().auth.getUser();
        if (data?.user) return;
        const status = (error as { status?: number } | null)?.status;
        const name = (error as { name?: string } | null)?.name;
        // A revoked session comes back from supabase-js as AuthSessionMissingError (status 400), as does a tab with no
        // token left; 401 and 403 are the auth server refusing outright.
        if (status === 401 || status === 403 || name === "AuthSessionMissingError") leave();
      } catch {
        /* no browser client, or the check itself failed: stay */
      } finally {
        checkingRef.current = false;
        if (signedOutMidCheckRef.current && !leftRef.current) leave();
        signedOutMidCheckRef.current = false;
      }
    };
    const watched: typeof window.fetch = async (input, init) => {
      const res = await original(input, init);
      if (res.status === 401 && isOwnApi(input)) {
        void res
          .clone()
          .json()
          .catch(() => null)
          .then((body) => {
            if (isSignedOut(401, body)) void confirm();
          });
      }
      return res;
    };
    window.fetch = watched;
    return () => {
      if (window.fetch === watched) window.fetch = original;
    };
  }, [userId, leave]);
  // While the banner shows, the page is marked so the toasts move down below it rather than covering its sign-in link
  // (supervisor round 34: the toasts, a layer above this banner, sat over it).
  useEffect(() => {
    if (!held || typeof document === "undefined") return;
    const root = document.documentElement;
    root.dataset.sessionEnded = "1";
    return () => {
      delete root.dataset.sessionEnded;
    };
  }, [held]);
  if (!held) return null;
  return (
    <div role="alert" className="fixed inset-x-0 top-0 z-[100] border-b-2 border-amber-500 bg-surface-raised px-4 py-2 text-center text-sm text-primary shadow-sm">
      Your sign-in has ended.{" "}
      {/* A new tab, so this page and what is typed on it stay (supervisor round 13): signing in there tells this tab,
          which carries on once the auth server confirms it. */}
      <a href={held} target="_blank" rel="noopener" className="font-semibold underline">
        Sign in again in a new tab
      </a>
      , then come back here. Everything on this page stays here.
    </div>
  );
}

/** This app's own API (a relative /api/ path, or the same origin's): a 401 from anywhere else says nothing about this sign-in. */
function isOwnApi(input: RequestInfo | URL): boolean {
  try {
    const raw = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const url = new URL(raw, window.location.href);
    return url.origin === window.location.origin && url.pathname.startsWith("/api/");
  } catch {
    return false;
  }
}
