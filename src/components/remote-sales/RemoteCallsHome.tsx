"use client";

import { HomeAsk } from "./HomeAsk";
import { useEffect } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useRemoteMacroMode } from "@/lib/hooks/useRemoteMacroMode";
import { useRemoteLeadState } from "@/lib/hooks/useCurrentUserRole";
import { markTodaySeen } from "@/lib/coach/remote/todayShown";
import { StartSessionPanel } from "@/components/sales-coach/StartSessionPanel";
import { GettingStarted } from "@/components/remote-sales/GettingStarted";
import { DialPanel } from "@/components/remote-sales/DialPanel";

/**
 * Remote Sales → Calls: starting a call (founder edits 2026-11-30 E5, 2026-12-01 M1: "Calls section should only be for
 * the action of calling"; the list of calls and its counts are on Recordings).
 *
 * In Macro Mode there is no Calls tab (2026-12-01 M2: "This should be the first page, when they open. Take calls section
 * out"): Remote Sales always opens on Today, which holds the start-a-call panel and the Macro Mode switch. So this page
 * sends a Macro Mode visit to Today, every time.
 */
export function RemoteCallsHome() {
  const router = useRouter();
  const { enabled: macro } = useRemoteMacroMode();
  const leads = useRemoteLeadState();
  // Calls under "More" (a manager's or admin's, 2026-12-16) asks for this page itself; the module's address alone
  // opens the mode's first page.
  const askedForCalls = useSearchParams()?.get("view") === "calls";
  // Where the module's address opens, once both answers are in:
  //   · a manager or admin → Team, their own page (Moses's revisions, 2026-12-23: "Manager will have a different page"),
  //     in either mode; Calls under More still asks for this page itself;
  //   · a rep → Today in Action, Profile in Coaching ("first page should be this Profile section", 2026-12-16);
  //   · a role that could not be read ("unknown") → the rep's page, which everyone may open (C4, 2026-12-24).
  const dest =
    macro === null || leads === null
      ? null
      : leads === true
        ? askedForCalls
          ? null
          : "/dashboard/remote-sales/team"
        : macro
          ? "/dashboard/remote-sales/today"
          : "/dashboard/remote-sales/profile";
  useEffect(() => {
    if (!dest) return;
    if (dest.endsWith("/today")) markTodaySeen();
    router.replace(dest);
  }, [dest, router]);
  // While the mode or role is being read, and on the way elsewhere, show nothing — never a flash of Calls.
  if (macro === null || leads !== true || !askedForCalls) return null;

  return (
    <div className="space-y-6">
      {/* The manager dashboard (founder's Coaching mode edits, 2026-12-18: "The manager dashboard metrics for reps") was
          on this page above a collapsed "Start a call". It is now the Team tab, a manager's first page (2026-12-23), so
          this page is back to the action of calling (2026-12-01 M1), open rather than collapsed. */}
      <div>
        {/* The Macro Mode switch is in the Remote Sales header on every page (team feedback 2026-12-01, V3). */}
        {/* F36.40: first-week checklist; disappears when done or hidden. */}
        <GettingStarted />
        <HomeAsk />
        <section aria-label="Start a remote call">
          <h2 className="mb-2 text-sm font-semibold text-primary">Start a call</h2>
          <p className="mb-3 text-xs text-secondary">
            Choose <b>Online video</b> or <b>Phone</b>. On the call&apos;s page, record it live or upload the recording; it is
            transcribed, analyzed and scored automatically. Your calls are under <b>Recordings</b>.
          </p>
          {/* Dial from EloState (D13): shows only when the dialer is switched on for this company. */}
          <DialPanel />
          <StartSessionPanel module="remote_sales" />
        </section>
      </div>
    </div>
  );
}
