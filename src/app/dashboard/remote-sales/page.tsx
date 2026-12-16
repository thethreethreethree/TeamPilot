import { Suspense } from "react";
import { RemoteCallsHome } from "@/components/remote-sales/RemoteCallsHome";

// RemoteCallsHome reads ?view=calls (Calls under More, 2026-12-16), so it sits in a Suspense boundary.
export default function RemoteSalesCallsPage() {
  return (
    <Suspense fallback={null}>
      <RemoteCallsHome />
    </Suspense>
  );
}
