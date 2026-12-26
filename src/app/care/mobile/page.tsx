import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { CareRadialHome } from "@/components/care/mobile/CareRadialHome";
import { SessionWatch } from "@/components/system/SessionWatch";
import { VersionWatcher } from "@/components/system/VersionWatcher";
import { TopNotices } from "@/components/system/TopNotices";

/**
 * Mobile C.A.R.E — radial home (founder 2026-07-25).
 *
 * Deliberately OUTSIDE /dashboard/care so it does NOT get wrapped in the desktop
 * CareShell (that layout renders its own fixed full-screen shell — nesting the
 * radial inside it would double-stack two full-screen surfaces). This route is
 * its own full-screen mobile surface.
 *
 * Auth: page-level gate here (redirect unauthenticated to /login); the data is
 * additionally protected because every /api/care/agent/* route the radial calls
 * runs requireCareAgent. Reachability (A31): the entry URL is /care/mobile —
 * follow-up is auto-routing small screens here or adding a nav affordance.
 */
export const metadata = {
  title: "C.A.R.E — Mobile",
};

export default async function CareMobilePage() {
  const sb = await createClient();
  const {
    data: { user },
  } = await sb.auth.getUser();
  if (!user) redirect("/login?next=%2Fcare%2Fmobile"); // back here after sign-in, as the middleware sends it
  // The phone screen follows the browser session too (SessionWatch, as the dashboard does), and the deployed version
  // (VersionWatcher, review round 49): a phone left open across an update kept the old bundle, its old Summarize and
  // Dissect, and was never offered the reload. It holds a reload while a reply is typed or a call is recording.
  return (
    <>
      <SessionWatch userId={user.id} signedInAt={user.last_sign_in_at ?? null} />
      <VersionWatcher />
      {/* The outage notice too: the dashboard layout's copy never reached this phone screen (review round 55). */}
      <TopNotices />
      <CareRadialHome />
    </>
  );
}
