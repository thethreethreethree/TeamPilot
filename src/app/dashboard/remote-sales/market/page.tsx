"use client";

import { MarketView } from "@/components/remote-sales/MarketView";
import { FeatureRequests } from "@/components/remote-sales/FeatureRequests";

/**
 * Remote Sales → Market: competitors and topics across phone and video calls (2026-11-23; ledger F14.6), and the
 * feature requests reps flagged on calls (0488; C-CI-81).
 */
export default function RemoteSalesMarketPage() {
  return (
    <div className="space-y-4">
      <MarketView module="remote_sales" />
      <FeatureRequests />
    </div>
  );
}
