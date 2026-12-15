"use client";

import { ModuleErrorScreen } from "@/components/system/ModuleErrorScreen";

/** A Remote Sales page that throws is caught here, inside the Remote Sales shell (audit 2026-12-15). */
export default function RemoteSalesError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <ModuleErrorScreen error={error} reset={reset} moduleName="Remote Sales" homeHref="/dashboard/remote-sales" homeLabel="Remote Sales home" />;
}
