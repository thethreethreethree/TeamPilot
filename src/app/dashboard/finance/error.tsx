"use client";

import { ModuleErrorScreen } from "@/components/system/ModuleErrorScreen";

/** A Finance page that throws is caught here, with a way back to the Finance home (audit 2026-12-15). */
export default function FinanceError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <ModuleErrorScreen error={error} reset={reset} moduleName="Finance" homeHref="/dashboard/finance" homeLabel="Finance home" />;
}
