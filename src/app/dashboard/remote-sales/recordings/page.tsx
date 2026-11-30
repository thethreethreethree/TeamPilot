"use client";

import { RemoteCallsList } from "@/components/remote-sales/RemoteCallsList";
import { useRemoteMacroMode } from "@/lib/hooks/useRemoteMacroMode";

/**
 * Remote Sales → Recordings (founder edits 2026-11-30 E5 and 2026-12-01 M1): the list of calls has its own tab, in Macro
 * Mode and out of it, so Calls is only for starting one. Every call the person may open — their own, or their team's for
 * a manager. With Macro Mode off it also shows the at-a-glance counts (Macro Mode: "nothing else").
 */
export default function RemoteSalesRecordingsPage() {
  const { enabled: macro } = useRemoteMacroMode();
  return <RemoteCallsList heading="Recordings" tiles={macro === false} />;
}
