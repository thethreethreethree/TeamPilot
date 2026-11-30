import { KeywordTrackers } from "@/components/sales-coach/KeywordTrackers";
import { ObjectionTracker } from "@/components/remote-sales/ObjectionTracker";

/**
 * Remote Sales → Trackers: the objection tracker first (RSS Phase 18; founder "Macro Mode Off.pdf" p.5 "TRACKER SECTION —
 * Add a Objection Tracker"), then keyword trackers matched on every call's transcript (plan Phase 3).
 */
export default function RemoteSalesTrackersPage() {
  return (
    <div className="space-y-6">
      <ObjectionTracker />
      <KeywordTrackers />
    </div>
  );
}
