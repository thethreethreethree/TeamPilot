"use client";

import { ModuleErrorScreen } from "@/components/system/ModuleErrorScreen";

/** A Schedule page that throws is caught here, with a way back to the Schedule home (audit 2026-12-15). */
export default function ScheduleError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <ModuleErrorScreen error={error} reset={reset} moduleName="Schedule" homeHref="/dashboard/schedule" homeLabel="Schedule home" />;
}
