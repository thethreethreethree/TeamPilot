"use client";

import { SalesTeamAccess } from "@/components/team/SalesTeamAccess";

/**
 * Remote Sales → People (2026-12-23): add reps and set who can use Remote Sales. A Remote-Sales-only account is locked to
 * this module, so its owner manages the team here rather than in Sales Coach → Team (the same roster and roles).
 */
export default function RemoteSalesPeoplePage() {
  return <SalesTeamAccess product="Remote Sales" title="People" subtitle="Who uses Remote Sales, and their roles" plainHeader />;
}
