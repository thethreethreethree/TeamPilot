"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowLeft, ChevronDown, PhoneCall, Settings, Users } from "lucide-react";
import { useCurrentUserRole, useRemoteLeadState, isCompanyAdminRole } from "@/lib/hooks/useCurrentUserRole";
import { supabaseEnabled } from "@/lib/supabase/client";
import { SignOutButton } from "@/components/auth/SignOutButton";
import { RemoteConfinedContext } from "@/components/remote-sales/RemoteConfined";
import { useHubFrameInert } from "@/lib/hooks/useHubFrameInert";
import { HubCoveredContext } from "@/components/layout/HubCovered";
import { LearningModeFab } from "@/components/learning/LearningModeFab";
import { useRemoteMacroMode } from "@/lib/hooks/useRemoteMacroMode";
import { NotificationBell } from "@/components/sales-coach/NotificationBell";
import { RemoteMacroToggle } from "@/components/remote-sales/RemoteMacroToggle";
import { useRepFeatures } from "@/lib/hooks/useRepFeatures";
import { CALLS_VIEW, tabsFor, type Tab } from "@/lib/coach/remote/repFeatures";

/**
 * The Remote Sales module's frame: its name, what it is, and its sections as tabs. The sections follow the RSS
 * build plan's phases (docs/rss/docs/07-BUILD-ORDER.md): Calls (capture, session page, scoring), Coaching (the
 * coaching loop), Search and Library (find and reuse), Trackers (detection), Training, Protection. Tabs a role
 * cannot use are not shown: Coaching and Trackers to Sales Coach managers, Protection to company admins. In Coaching mode
 * these sit behind "More", collapsed by default; the bar itself is the six Coaching tabs (founder 2026-12-16).
 */
const TABS: Array<{ href: string; label: string; who: "all" | "manager" | "admin" }> = [
  { href: "/dashboard/remote-sales", label: "Calls", who: "all" },
  // Founder edits 2026-12-01 (M1): the calls list has its own tab with Macro Mode off too.
  { href: "/dashboard/remote-sales/recordings", label: "Recordings", who: "all" },
  { href: "/dashboard/remote-sales/pipeline", label: "Pipeline", who: "all" },
  { href: "/dashboard/remote-sales/accounts", label: "Accounts", who: "all" },
  // C-AI-28: one place to ask across the pipeline or accounts, and the questions saved on calls.
  { href: "/dashboard/remote-sales/assistant", label: "Assistant", who: "all" },
  { href: "/dashboard/remote-sales/engage", label: "Engage", who: "all" },
  { href: "/dashboard/remote-sales/scoreboard", label: "Scoreboard", who: "all" },
  { href: "/dashboard/remote-sales/competition", label: "Competition", who: "all" },
  { href: "/dashboard/remote-sales/coaching", label: "Coaching", who: "manager" },
  { href: "/dashboard/remote-sales/search", label: "Search", who: "all" },
  { href: "/dashboard/remote-sales/library", label: "Library", who: "all" },
  // Phase 22b (F13.11): Ask answers kept as documents, revisable; each is its owner's.
  { href: "/dashboard/remote-sales/documents", label: "Documents", who: "all" },
  { href: "/dashboard/remote-sales/trackers", label: "Trackers", who: "manager" },
  { href: "/dashboard/remote-sales/market", label: "Market", who: "manager" },
  { href: "/dashboard/remote-sales/training", label: "Training", who: "all" },
  { href: "/dashboard/remote-sales/protection", label: "Protection", who: "admin" },
];

/**
 * Macro Mode (0303, docs/rss/MACRO-MODE-SPEC.md): the simplified system — the rep's day, their pipeline, their calls.
 * Everyone in Macro Mode sees the PDF's three places — Today, Pipeline, Calls (founder picker 2026-11-25, "PDF screens
 * + team section": managers too; their section to review reps is "Whose pipeline" on Pipeline). Everything else is a
 * tap away by turning Macro Mode off on Calls.
 */
const MACRO_TABS: Array<{ href: string; label: string; who: "all" | "manager" | "admin" }> = [
  { href: "/dashboard/remote-sales/today", label: "Today", who: "all" },
  { href: "/dashboard/remote-sales/pipeline", label: "Pipeline", who: "all" },
  // Founder edits 2026-11-30 (E5) and 2026-12-01 (M2): no Calls tab — Today opens first and holds the start of a call;
  // the calls list is Recordings.
  { href: "/dashboard/remote-sales/recordings", label: "Recordings", who: "all" },
  // Founder revision 2026-12-13 (last item): Competition lives in Action mode.
  { href: "/dashboard/remote-sales/competition", label: "Competition", who: "all" },
];

/**
 * `locked` (0586, 2026-12-23): a Remote-Sales-only account. The shell then covers the whole window, like the Sales Coach
 * and C.A.R.E shells, so the hub sidebar the account cannot use is never on screen (Moses: "make sure the side bar isnt
 * there, so they don't get confused"), and it carries the sign-out that sidebar held.
 * `backTo`: a Sales-Coach-only account is also locked here (every hub sidebar link bounced it back to Sales Coach), so
 * the shell carries the way back to the module it came from.
 */
export function RemoteSalesShell({
  children,
  locked = false,
  backTo = null,
}: {
  children: React.ReactNode;
  locked?: boolean;
  backTo?: { href: string; label: string } | null;
}) {
  const pathname = usePathname() ?? "";
  // Locked, the shell covers the window, so the hub sidebar behind it is inert (S2, 2026-12-24).
  useHubFrameInert(locked);
  const isAdmin = isCompanyAdminRole(useCurrentUserRole());
  const { enabled: macro } = useRemoteMacroMode();
  // Manager or company admin, null while it is read. The bar waits for it as it waits for the mode, so a manager's
  // Team tab never appears a moment after the rest (the 2026-12-16 "shows those tabs, then reverts" complaint).
  const leadState = useRemoteLeadState();
  const leads = leadState === true;
  const ready = macro !== null && (leadState !== null || !supabaseEnabled);
  const shown = useRepFeatures();
  // Coaching vs Action (repFeatures.ts): Action = the old Macro Mode on; Coaching = the six Coaching tabs plus what the
  // company shows (0497) for every role, and for a manager or admin the rest of the module under More (2026-12-16).
  // No tabs until the saved mode is read, so the bar never shows one mode and then switches to the other.
  const { tabs, more } = !ready ? { tabs: [], more: [] } : tabsFor({ action: macro === true, leads, isAdmin, shown, full: TABS, actionTabs: MACRO_TABS });
  // Collapsed by default, on every page (founder 2026-12-16); only the person opens it.
  const [open, setOpen] = useState(false);
  const isActive = (t: Tab): boolean => {
    // Training (Coaching mode edits 2026-12-20) is current on any of its three pages.
    if (t.group) return t.group.some(isActive);
    // Calls covers a call page; Training covers practising an assignment.
    const onCall = pathname.startsWith("/dashboard/remote-sales/calls/");
    // A call page belongs to Recordings (where calls are listed), in and out of Macro Mode (2026-12-01 M1).
    if (t.href === "/dashboard/remote-sales" || t.href === CALLS_VIEW) return pathname === "/dashboard/remote-sales";
    if (t.href === "/dashboard/remote-sales/recordings") return pathname.startsWith(t.href) || onCall;
    return pathname.startsWith(t.href) || (t.href === "/dashboard/remote-sales/training" && pathname.startsWith("/dashboard/remote-sales/practice"));
  };
  const hereInMore = more.find(isActive) ?? null;
  const trainingHere = tabs.find((t) => t.group && isActive(t)) ?? null;
  const tab = (t: Tab) => {
    const active = isActive(t);
    return (
      <Link
        key={t.href}
        href={t.href}
        // Founder edits 2026-11-30 (E7): "Clicking on Today, Pipeline, Calls is slow … 1 second delay". These
        // routes sit under a dynamic layout, so the default prefetch stops at the loading boundary and every
        // tap waited on the server (the auth middleware). Macro Mode's few tabs are prefetched in full.
        prefetch={macro === true ? true : undefined}
        aria-current={active ? "page" : undefined}
        className={`whitespace-nowrap border-b-2 px-3 py-2 text-sm ${
          active ? "border-brand font-medium text-primary" : "border-transparent text-muted hover:text-primary"
        }`}
      >
        {t.label}
      </Link>
    );
  };

  return (
    <div className={locked ? "fixed inset-0 z-[60] top-[var(--top-notices-h,0px)] bottom-[var(--update-banner-h,0px)] overflow-y-auto bg-base" : "min-h-full bg-base"}>
      <header className="border-b border-default bg-surface">
        <div className="mx-auto max-w-6xl px-4 pt-5">
          {/* Wraps on a phone (supervisor round 2, 2026-12-24): with People, Settings and Sign out beside the switch, a
              375px screen squeezed the title to nothing; now the controls take a second row when the first is full. */}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-brand/15 text-brand">
              <PhoneCall className="h-5 w-5" aria-hidden />
            </span>
            <div className="min-w-[10rem] flex-1">
              <h1 className="text-lg font-semibold text-primary">Remote Sales</h1>
              <p className="text-xs text-secondary">
                {/* One line per mode for every role, so it doesn't change when the role arrives (2026-12-16). */}
                {macro === null ? "\u00a0" : macro ? "Your day, your pipeline, your calls — simple." : "Learn from your calls and your team."}
              </p>
            </div>
            {/* The Coaching / Action switch on every page (team feedback 2026-12-01, V3), then everyone's notices — a rep's call
                scored, a manager's feedback request (2026-11-26). */}
            <div className="ml-auto flex flex-wrap items-center justify-end gap-3">
              <RemoteMacroToggle compact />
              <NotificationBell />
              {/* Adding reps and setting roles (2026-12-23): a manager's or admin's, in both modes. */}
              {ready && leads && (
                <Link
                  href="/dashboard/remote-sales/people"
                  aria-current={pathname.startsWith("/dashboard/remote-sales/people") ? "page" : undefined}
                  title="People: add reps and set roles"
                  className="inline-flex items-center gap-1 rounded-md text-xs text-secondary hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
                >
                  <Users className="h-4 w-4" aria-hidden />
                  <span className="hidden sm:inline">People</span>
                </Link>
              )}
              {/* Settings (2026-12-24): password, two-factor sign-in and the team's quota and score visibility, which a
                  Remote-Sales-only account cannot reach anywhere else. Shown once the role is read, with People. */}
              {ready && (
                <Link
                  href="/dashboard/remote-sales/settings"
                  aria-current={pathname.startsWith("/dashboard/remote-sales/settings") ? "page" : undefined}
                  aria-label="Settings"
                  title="Settings"
                  className="inline-flex items-center gap-1 rounded-md text-xs text-secondary hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
                >
                  <Settings className="h-4 w-4" aria-hidden />
                </Link>
              )}
              {backTo && (
                <Link
                  href={backTo.href}
                  title={`Back to ${backTo.label}`}
                  aria-label={`Back to ${backTo.label}`}
                  className="inline-flex items-center gap-1 rounded-md text-xs text-secondary hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
                >
                  <ArrowLeft className="h-4 w-4" aria-hidden />
                  <span className="hidden sm:inline">{backTo.label}</span>
                </Link>
              )}
              {locked && <SignOutButton compact />}
            </div>
          </div>
          <nav className="-mb-px mt-4 flex min-h-[38px] gap-1 overflow-x-auto" aria-label="Remote Sales sections">
            {tabs.map(tab)}
            {more.length > 0 && (
              <button
                type="button"
                onClick={() => setOpen((o) => !o)}
                aria-expanded={open}
                aria-controls="remote-sales-more"
                title={open ? "Hide the other sections" : "Show the other sections"}
                className={`inline-flex items-center gap-1 whitespace-nowrap border-b-2 px-3 py-2 text-sm ${
                  hereInMore && !open ? "border-brand font-medium text-primary" : "border-transparent text-muted hover:text-primary"
                }`}
              >
                {hereInMore && !open ? `More · ${hereInMore.label}` : "More"}
                <ChevronDown className={`h-3.5 w-3.5 transition-transform ${open ? "rotate-180" : ""}`} aria-hidden />
              </button>
            )}
            {open && more.length > 0 && (
              <span id="remote-sales-more" className="flex gap-1 border-l border-default pl-1">
                {more.map(tab)}
              </span>
            )}
          </nav>
          {trainingHere?.group && (
            <nav className="-mb-px flex gap-1 overflow-x-auto border-t border-default/60 pt-1" aria-label="Training sections">
              {trainingHere.group.map(tab)}
            </nav>
          )}
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-6">
        {/* Confined = locked to Remote Sales alone; a Sales-Coach-only account has a way back (backTo). */}
        <HubCoveredContext.Provider value={locked}>
          <RemoteConfinedContext.Provider value={locked && !backTo}>{children}</RemoteConfinedContext.Provider>
        </HubCoveredContext.Provider>
      </main>
      {/* A locked shell covers the dashboard's Learning Mode button (z-40 under z-60), so it brings its own, as the
          Sales Coach and C.A.R.E shells do (cross-examination round 2, 2026-12-24). Unlocked, the dashboard's shows. */}
      {locked && <LearningModeFab />}
    </div>
  );
}
