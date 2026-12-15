"use client";

import { ModuleErrorScreen } from "@/components/system/ModuleErrorScreen";
import { SALES_COACH_ROOT } from "@/lib/auth/moduleAccess";

/** A Sales Coach page that throws is caught here, inside the Sales Coach shell (audit 2026-12-15). */
export default function SalesCoachError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <ModuleErrorScreen error={error} reset={reset} moduleName="Sales Coach" homeHref={SALES_COACH_ROOT} homeLabel="Sales Coach home" />;
}
