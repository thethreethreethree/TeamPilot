"use client";

import { RemoteCallsList } from "@/components/remote-sales/RemoteCallsList";

/**
 * Remote Sales → Recordings (founder edits 2026-11-30, E5): in Macro Mode the list of calls has its own tab, so Calls is
 * only for starting one. Every call the person may open — their own, or their team's for a manager.
 */
export default function RemoteSalesRecordingsPage() {
  return <RemoteCallsList heading="Recordings" />;
}
