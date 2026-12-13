import { ProtectionSettings } from "@/components/sales-coach/ProtectionSettings";
import { RepFeaturesPanel } from "@/components/remote-sales/RepFeaturesPanel";

/**
 * Remote Sales → Protection: what reps see (0497, the 2026-12-13 revision's hide-not-delete switch), then retention,
 * legal erasure, audit log, webhooks (plan Phases 8–9). Company admins.
 */
export default function RemoteSalesProtectionPage() {
  return (
    <>
      <RepFeaturesPanel />
      <ProtectionSettings />
    </>
  );
}
