"use client";

import { GraduationCap, Zap } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useRemoteMacroMode } from "@/lib/hooks/useRemoteMacroMode";

/**
 * The Remote Sales mode switch: Coaching or Action (founder "Online sales coach revision", 2026-12-13 — it replaces
 * "Macro Mode on/off", engineering words salespeople don't use). Action is what Macro Mode on was (Today · Pipeline ·
 * Recordings, three tabs per call; profiles.remote_macro_mode_enabled = true, 0303); Coaching is the learning side.
 * The rep's own, separate from Sales Coach's. In the Remote Sales header on every page (`compact`), so it is never a
 * one-way door.
 *
 * Switching opens the new mode's first page — Profile in Coaching, Today in Action (audit 2026-12-16): left where they
 * were, a rep switching on Today or Pipeline stood on a page outside the new mode's tabs. Recordings and a call's page
 * belong to both modes, so a switch there stays put.
 */
const BOTH_MODES = [
  "/dashboard/remote-sales/recordings",
  "/dashboard/remote-sales/team",
  "/dashboard/remote-sales/people",
  "/dashboard/remote-sales/settings",
] as const;
const FIRST_PAGE = { coaching: "/dashboard/remote-sales/profile", action: "/dashboard/remote-sales/today" } as const;
export function pageAfterSwitch(pathname: string, action: boolean): string | null {
  // Team, People and Settings are a manager's pages in both modes (2026-12-24, supervisor round 2): a manager on Team
  // who switched mode was sent to a rep's Profile or Today.
  const shared = BOTH_MODES.some((p) => pathname === p || pathname.startsWith(`${p}/`)) || pathname.startsWith("/dashboard/remote-sales/calls/");
  if (shared) return null;
  const target = action ? FIRST_PAGE.action : FIRST_PAGE.coaching;
  return pathname === target ? null : target;
}
const MODES = [
  { action: false, label: "Coaching", Icon: GraduationCap, hint: "Learn from your calls and your team" },
  { action: true, label: "Action", Icon: Zap, hint: "Your day, your pipeline, your calls" },
] as const;

export function RemoteMacroToggle({ compact = false }: { compact?: boolean } = {}) {
  const { enabled, saving, error, setMode } = useRemoteMacroMode();
  const router = useRouter();
  const pathname = usePathname() ?? "";
  const pick = (action: boolean) => {
    void setMode(action);
    const to = pageAfterSwitch(pathname, action);
    if (to) router.push(to);
  };
  const group = (
    <div role="group" aria-label="Mode" className="inline-flex rounded-full border border-default bg-base p-0.5">
      {MODES.map(({ action, label, Icon, hint }) => {
        const on = enabled !== null && enabled === action;
        return (
          <button
            key={label}
            type="button"
            aria-pressed={on}
            title={hint}
            disabled={enabled === null || saving}
            onClick={() => !on && pick(action)}
            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold transition-colors disabled:opacity-60 ${on ? "bg-brand text-ink-900" : "text-secondary hover:text-primary"}`}
          >
            <Icon className="h-3.5 w-3.5" aria-hidden /> {label}
          </button>
        );
      })}
    </div>
  );
  if (compact) {
    return (
      <div className="flex items-center gap-2">
        {group}
        {/* Seen, not only heard: as a screen-reader line and a tooltip, a failed switch showed sighted reps nothing (review 2026-12-15). */}
        {error && <span role="alert" className="text-[11px] text-amber-700 dark:text-amber-300">{error}</span>}
      </div>
    );
  }
  return (
    <div className="rounded-xl border border-default bg-surface p-3.5">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-primary">Mode</p>
          {enabled !== null && (
            <p className="mt-0.5 text-[11px] text-muted">
              {enabled
                ? "Action: your day, your pipeline and your calls — each call as Highlights, Coaching and Next Meeting."
                : "Coaching: your profile, recordings, the library, objections, role-play and the leaderboard. Switch to Action when you're making calls."}
            </p>
          )}
        </div>
        {group}
      </div>
      {error && <p role="alert" className="mt-2 text-xs text-amber-700 dark:text-amber-300">{error}</p>}
    </div>
  );
}
