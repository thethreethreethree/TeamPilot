"use client";

import { ModuleErrorScreen } from "@/components/system/ModuleErrorScreen";

/**
 * A Team Chat page that throws is caught here (audit 2026-12-15). Team Chat installs as its own app scoped to
 * /dashboard/chats, so the way back must stay inside that scope; the dashboard boundary's link to /dashboard would
 * leave the installed app.
 */
export default function ChatsError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <ModuleErrorScreen error={error} reset={reset} moduleName="Team Chat" homeHref="/dashboard/chats" homeLabel="Team Chat home" />;
}
