"use client";

import { RemoteCallsList } from "@/components/remote-sales/RemoteCallsList";
import { useRemoteMacroMode } from "@/lib/hooks/useRemoteMacroMode";
import { MyWorkOnLoader } from "@/components/remote-sales/MyWorkOn";
import { BulkRecordingImport } from "@/components/remote-sales/BulkRecordingImport";

/**
 * Remote Sales → Recordings (founder edits 2026-11-30 E5 and 2026-12-01 M1): the list of calls has its own tab, in Macro
 * Mode and out of it, so Calls is only for starting one. Every call the person may open — their own, or their team's for
 * a manager. With Macro Mode off it also shows the at-a-glance counts (Macro Mode: "nothing else"). C-CI-87: with Macro Mode off, the booked
 * calls through next week sit above the list, so recorded, in-progress and upcoming calls are on one page.
 *
 * Coaching mode edits PDF (2026-12-20): in Coaching, Recordings is Action's list — the counts and upcoming calls kept,
 * folded under one closed row — with "What I need to work on" at the bottom. One list in one place in both modes, so the
 * mode arriving never remounts it (one read of the calls).
 *
 * C-CI-98: "Import past recordings" (folded) brings in calls recorded elsewhere, one call per file. Not in Macro Mode,
 * which shows the list and nothing else.
 */
export default function RemoteSalesRecordingsPage() {
  const { enabled: macro } = useRemoteMacroMode();
  const coaching = macro === false;
  return (
    <div className="space-y-6">
      <RemoteCallsList heading="Recordings" tiles={coaching} upcoming={coaching} foldExtras />
      {coaching && <BulkRecordingImport />}
      {coaching && <MyWorkOnLoader />}
    </div>
  );
}
