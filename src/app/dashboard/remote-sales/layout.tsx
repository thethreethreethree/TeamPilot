import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { supabaseEnabled } from "@/lib/supabase/config";
import { lockFromPilotModule, moduleGateDecision, moduleHome } from "@/lib/auth/moduleAccess";
import { isSalesCoachMember } from "@/lib/coach/v5/skillAccess";
import { ModuleNoAccess } from "@/components/auth/ModuleNoAccess";
import { RemoteSalesShell } from "@/components/remote-sales/RemoteSalesShell";
import type { Metadata } from "next";

// The tab reads "Remote Sales · ELOSTATE"; each section's own layout names itself, e.g. "Pipeline · Remote Sales · ELOSTATE"
// (2026-12-15). Before, every tab in the module read "ELOSTATE".
export const metadata: Metadata = {
  title: { default: "Remote Sales", template: "%s · Remote Sales · ELOSTATE" },
};

/**
 * Remote Sales — the home of the RSS build (docs/rss: phone and video sales calls, coaching loop, search and
 * library, trackers, training, protection). Same access decision as the Sales Coach layout (membership + the 0207
 * module lock, moduleGateDecision), so a non-member never reaches it and a locked non-member is held, not looped.
 * Its own shell: the plan's sections as one module, not the old Sales Coach pages.
 */
export default async function RemoteSalesLayout({ children }: { children: React.ReactNode }) {
  let locked = false;
  let backTo: { href: string; label: string } | null = null;
  if (supabaseEnabled) {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (user) {
      const { data: profile } = await supabase
        .from("profiles")
        .select("role, sales_coach_role, companies(access_module)")
        .eq("id", user.id)
        .maybeSingle();
      const member = isSalesCoachMember({
        role: (profile?.role as string | null) ?? null,
        sales_coach_role: (profile?.sales_coach_role as string | null) ?? null,
        company_id: null,
      });
      const company = (profile?.companies ?? null) as { access_module?: string | null } | null;
      const lock = lockFromPilotModule(company?.access_module ?? null);
      const gate = moduleGateDecision(member, !!lock);
      if (gate === "hub") redirect("/dashboard");
      if (gate === "hold") return <ModuleNoAccess module={lock === "remote_sales" ? "remote_sales" : "sales_coach"} />;
      // A locked account never sees the hub sidebar here: every link in it would bounce it back to its module. A
      // Remote-Sales-only account is confined to this module; a Sales-Coach-only account gets the way back to Sales Coach.
      locked = lock === "remote_sales" || lock === "sales_coach";
      if (lock === "sales_coach") backTo = { href: moduleHome("sales_coach"), label: "Sales Coach" };
    }
  }
  return (
    <RemoteSalesShell locked={locked} backTo={backTo}>
      {children}
    </RemoteSalesShell>
  );
}
