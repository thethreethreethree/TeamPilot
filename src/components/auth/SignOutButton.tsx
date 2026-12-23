"use client";

import { useState } from "react";
import { Loader2, LogOut } from "lucide-react";
import { createClient, supabaseEnabled } from "@/lib/supabase/client";
import { prepareSignOut } from "@/lib/auth/prepareSignOut";

/**
 * Sign out, for a module-locked account. Its module's shell covers the hub sidebar (whose sign-out is the only other
 * one), so without this a Remote Sales, Sales Coach or C.A.R.E only account had no way to sign out (2026-12-24).
 * Same steps as the sidebar and ModuleNoAccess: clear this browser's notices and drafts, end the session, then a full
 * navigation so the login page reads the cookies afresh.
 */
export function SignOutButton({ className = "", compact = false }: { className?: string; compact?: boolean }) {
  const [busy, setBusy] = useState(false);
  const signOut = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await prepareSignOut();
      if (supabaseEnabled) await createClient().auth.signOut();
    } finally {
      window.location.href = "/login";
    }
  };
  return (
    <button
      type="button"
      onClick={signOut}
      disabled={busy}
      title="Sign out"
      aria-label="Sign out"
      className={`inline-flex items-center gap-1.5 rounded-md text-xs text-secondary hover:text-primary disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand ${className}`}
    >
      {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <LogOut className="h-4 w-4" aria-hidden />}
      {!compact && <span>{busy ? "Signing out…" : "Sign out"}</span>}
    </button>
  );
}
