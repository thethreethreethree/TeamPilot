"use client";

import { HomeAsk } from "./HomeAsk";
import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useRemoteMacroMode } from "@/lib/hooks/useRemoteMacroMode";
import { useRemoteLeadState } from "@/lib/hooks/useCurrentUserRole";
import { markTodaySeen } from "@/lib/coach/remote/todayShown";
import { StartSessionPanel } from "@/components/sales-coach/StartSessionPanel";
import { GettingStarted } from "@/components/remote-sales/GettingStarted";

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
  // Coaching vs Action (2026-12-13 revision): a rep in Coaching opens on their Profile ("first page should be this
  // Profile section"); managers and admins keep Calls. Decided only once both answers are in.
  const repCoaching = macro === false && leads === false;
  useEffect(() => {
    if (macro === true) {
      markTodaySeen();
      router.replace("/dashboard/remote-sales/today");
    } else if (repCoaching) {
      router.replace("/dashboard/remote-sales/profile");
    }
  }, [macro, repCoaching, router]);
  // While the mode or role is being read, and on the way to Today or Profile, show nothing — never a flash of Calls.
  if (macro !== false || leads !== true) return null;

  return (
    <div className="space-y-6">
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
        <StartSessionPanel module="remote_sales" />
      </section>
    </div>
  );
}
