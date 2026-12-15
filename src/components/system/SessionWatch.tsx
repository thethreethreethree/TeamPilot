"use client";

import { useEffect } from "react";
import { createClient } from "@/lib/supabase/client";

/** Where a tab goes when its session ends: the branded Sales Coach sign-in from that area, the main one otherwise. */
export function signInPathFor(path: string): string {
  return path.startsWith("/dashboard/sales-coach") ? "/sales-coach/login" : "/login";
}

/**
 * A signed-in tab follows the browser's session (review 2026-12-15). Signing out in one tab left every other open tab
 * showing the previous person's screen until someone clicked; on a shared device that is the next person reading it.
 * Supabase tells every tab of a sign-out or a new sign-in; this tab now leaves for sign-in on the first, and reloads as
 * the new person on the second. No ?next=: the next person should not land on the previous person's page.
 */
export function SessionWatch({ userId }: { userId: string | null }) {
  useEffect(() => {
    if (!userId) return;
    let sub: { unsubscribe: () => void } | null = null;
    try {
      sub = createClient().auth.onAuthStateChange((event, session) => {
        if (event === "SIGNED_OUT") window.location.replace(signInPathFor(window.location.pathname));
        else if (event === "SIGNED_IN" && session?.user?.id && session.user.id !== userId) window.location.reload();
      }).data.subscription;
    } catch {
      /* no browser client (unconfigured env): nothing to follow */
    }
    return () => sub?.unsubscribe();
  }, [userId]);
  return null;
}
