import type { Metadata } from "next";
import { Suspense } from "react";
import Sidebar from "@/components/layout/Sidebar";
import CommandPalette from "@/components/layout/CommandPalette";
import { ToastProvider } from "@/components/ui/toast";
import { LearningModeProvider } from "@/components/learning/LearningModeProvider";
import { ExperienceModeProvider } from "@/components/experience/ExperienceModeProvider";
import type { ExperienceMode } from "@/lib/experience/mode";
import { LearningModeFab } from "@/components/learning/LearningModeFab";
import { AskJeffPanel } from "@/components/learning/AskJeffPanel";
import { VersionWatcher } from "@/components/system/VersionWatcher";
import { BrowserOwner } from "@/components/system/BrowserOwner";
import { SessionWatch } from "@/components/system/SessionWatch";
import { OutageNotice } from "@/components/system/OutageNotice";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { supabaseEnabled } from "@/lib/supabase/config";
import { lockFromPilotModule } from "@/lib/auth/moduleAccess";

/**
 * Team Chat PWA install affordance — dashboard-wide.
 *
 * The dashboard layout overrides the root manifest with the team-chat
 * variant. This means every /dashboard/* page tells the browser the
 * installable app is "Team Chat" (focused chat-only PWA) rather than
 * the broader "ELOSTATE" PWA.
 *
 * Conscious tradeoff: pages like /dashboard/team, /dashboard/settings
 * also surface "Install Team Chat" in their browser install affordance.
 * This is aligned with the user's explicit decision that the focused
 * team-chat PWA is the primary install target. The root manifest still
 * applies to non-dashboard surfaces (/login, /onboarding, /pitch).
 *
 * The Apple PWA meta tags previously set on /dashboard/chats/layout.tsx
 * remain there — they apply to the chat subtree only, which is fine
 * because iOS reads them on the page where the user actually triggers
 * "Add to Home Screen".
 */
export const metadata: Metadata = {
  manifest: "/team-chat-manifest.webmanifest",
};

/**
 * Dashboard layout — server-side auth + onboarding gate.
 *
 * Why server-side (not a client `useEffect` redirect): a client redirect
 * would render the dashboard frame momentarily before kicking the user
 * to /login or /onboarding, which flashes empty state and looks broken.
 * Server-side `redirect()` prevents the half-render entirely.
 *
 * Demo mode bypasses the gate — there's no auth in demo mode, the
 * dashboard's demo branches still work, and forcing demo users through
 * /login or /onboarding would be hostile.
 */
export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // Read the experience dial SERVER-SIDE so the first paint already matches the
  // user's mode (audit F1 fix): the client provider previously defaulted to
  // 'standard' until a /api/me fetch resolved, so an Expert user's first render
  // flickered the simplified UI before correcting. Passing it as initialMode means
  // SSR and hydration both start from the real mode — no flicker, no hydration
  // mismatch, and "Expert exactly as-is" holds from the very first frame. Read from
  // the SAME profile query that already gates onboarding — no extra round-trip.
  let initialMode: ExperienceMode = "standard";
  // §A26 sibling of the F1 fix: learning-mode hints used the same default-then-fetch
  // pattern (hints appeared a frame late for users who had them on). undefined =
  // "server didn't read it" → the client falls back to its own fetch.
  let initialLearningEnabled: boolean | undefined = undefined;
  // Revenue phase 11 (0397): a sandbox company says "Sample data" on every page. Best-effort like the preferences read.
  let sandbox = false;
  // A module-locked account (0207/0586) works inside one module's full-screen shell. The command palette lists hub pages
  // it cannot open (each bounced home), so it is not mounted for one (supervisor 2026-12-24). Fail-open: unread → shown.
  let moduleLocked = false;
  // Who is signed in, for BrowserOwner: a different person on this browser clears the previous person's drafts.
  let signedInId: string | null = null;
  // When this person last signed in: a chosen sign-out marked before it is spent (SessionWatch).
  let signedInAt: string | null = null;
  if (supabaseEnabled) {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      // Live mode without a session — send to /login.
      redirect("/login");
    }
    signedInId = user.id;
    signedInAt = user.last_sign_in_at ?? null;

    // Even with a session, the user might not have completed onboarding
    // (just signed up, no company yet). Redirect them through the flow.
    // CRITICAL onboarding gate — company_id ONLY. Deliberately NOT joined with the
    // preference columns: coupling this gate to a migration-added column means a
    // single missing column (unapplied migration, fresh deploy) bounces EVERY
    // dashboard user to onboarding. That is the 2026-07-03 migration-coupling outage
    // class; the gate stays on the column that has always existed.
    const { data: profile, error: profileErr } = await supabase
      .from("profiles")
      .select("company_id")
      .eq("id", user.id)
      .maybeSingle();
    // A failed read is not "no company yet": it sent a set-up user to onboarding (review 2026-12-14). Throw to the
    // error boundary, which offers a retry.
    if (profileErr) throw new Error(`[dashboard] profile read failed: ${profileErr.message}`);
    if (!profile?.company_id) {
      redirect("/onboarding");
    }
    // Forced first-login password change (0235): a user the admin created with a SHARED team password must set
    // their own password before using the app (else the shared credential stays live on their account). SEPARATE
    // best-effort read — same migration-coupling discipline as the onboarding gate: if must_change_password is
    // missing (unapplied migration), this errors, the flag reads falsy, and the gate is simply inactive rather
    // than bouncing every user. /set-password lives OUTSIDE /dashboard, so there is no redirect loop.
    const { data: pwGate, error: pwGateErr } = await supabase
      .from("profiles")
      .select("must_change_password")
      .eq("id", user.id)
      .maybeSingle();
    // ONLY the missing column (42703, unapplied 0235) stands the gate down. Any other failure used to as well, so a
    // transient error let a user still on the shared team password into the app (review 2026-12-14): fail closed.
    if (pwGateErr && String(pwGateErr.code) !== "42703") {
      throw new Error(`[dashboard] password-gate read failed: ${pwGateErr.message}`);
    }
    if (pwGate?.must_change_password) {
      redirect("/set-password");
    }
    // Preferences — a SEPARATE, best-effort read. If experience_mode /
    // learning_mode_enabled are missing (migration not applied somewhere), this
    // query errors, `prefs` is null, and we keep the safe defaults (standard /
    // client-fetch fallback) WITHOUT touching the gate above. Migration-coupling
    // lesson: the preference read must never be able to break the critical path.
    const { data: prefs } = await supabase
      .from("profiles")
      .select("experience_mode, learning_mode_enabled")
      .eq("id", user.id)
      .maybeSingle();
    if (prefs) {
      initialMode = prefs.experience_mode === "expert" ? "expert" : "standard";
      initialLearningEnabled = Boolean(prefs.learning_mode_enabled);
    }
    // A separate read (migration-coupling discipline, as above): before 0397 it errors and there's simply no banner.
    const { data: co } = await supabase.from("companies").select("is_sandbox, access_module").eq("id", profile.company_id).maybeSingle();
    sandbox = co?.is_sandbox === true;
    moduleLocked = lockFromPilotModule((co?.access_module as string | null | undefined) ?? null) !== null;
  }

  return (
    <ToastProvider>
      <LearningModeProvider initialEnabled={initialLearningEnabled}>
       <ExperienceModeProvider initialMode={initialMode}>
        <div className="flex min-h-screen bg-base overflow-x-hidden">
          {/* Skip-to-content link for keyboard / screen-reader users.
              Hidden by default; appears in the top-left when focused
              via Tab so the user can jump past the sidebar nav. */}
          <a
            href="#main-content"
            className="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-[100] focus:px-3 focus:py-2 focus:bg-ember-400 focus:text-[#09090B] focus:font-semibold focus:rounded-md focus:text-xs focus:shadow-glow"
          >
            Skip to main content
          </a>
          <Sidebar />
          {/* min-w-0 on <main> is the load-bearing guard against children
              (chat URLs, long table cells, etc.) pushing the page wider
              than the viewport. Combined with overflow-x-hidden it
              structurally prevents horizontal scroll on mobile. */}
          <main
            id="main-content"
            className="flex-1 md:ml-64 min-h-screen min-w-0 overflow-x-hidden"
          >
            {sandbox && (
              <div role="status" className="border-b border-amber-500/40 bg-amber-500/10 px-4 py-1.5 text-center text-xs text-primary">
                Sample data — this is a demo company for trials and training. Nothing here is a real customer.
              </div>
            )}
            {/* Catch-all Suspense boundary. Any dashboard page (or a child component it renders) that calls
                useSearchParams() needs a Suspense boundary above it, or the page fails to prerender at build
                time (missing-suspense-with-csr-bailout) — which is CI-visible even where a secretless build
                keeps the route static. This boundary covers every /dashboard/** page, including those whose
                useSearchParams lives in a nested component and so isn't obvious at the page level. */}
            <OutageNotice />
            <BrowserOwner userId={signedInId} />
            <SessionWatch userId={signedInId} signedInAt={signedInAt} />
            <Suspense fallback={null}>{children}</Suspense>
          </main>
          {!moduleLocked && <CommandPalette />}
          {/* Lightbulb FAB — renders only when the user's preference is
              enabled AND the resolved theme is dark. The brand mark IS
              the FAB; clicking it illuminates the page. Tagged as hub frame (cross-examination round 3, 2026-12-24):
              a covering module shell renders its own, and this one, out of sight under it, left the Tab order. */}
          <div data-hub-frame className="contents">
            <LearningModeFab />
          </div>
          {/* Ask Jeff slide-out — opens when a LearningHint's "Ask
              Jeff what this does" button is clicked. */}
          <AskJeffPanel />
          {/* Detects a stale running client (esp. an installed PWA that resumed an
              old bundle) vs the deployed commit, and offers a one-tap reload — the
              structural cure for the recurring "I still see the old version". */}
          <VersionWatcher />
        </div>
       </ExperienceModeProvider>
      </LearningModeProvider>
    </ToastProvider>
  );
}
