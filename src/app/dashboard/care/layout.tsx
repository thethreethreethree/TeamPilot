import { CareShell } from "@/components/care/CareShell";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { supabaseEnabled } from "@/lib/supabase/config";
import { deriveCareAccess } from "@/lib/api/careAgentAuth";
import { lockFromPilotModule, moduleGateDecision } from "@/lib/auth/moduleAccess";
import { ModuleNoAccess } from "@/components/auth/ModuleNoAccess";
import type { Metadata } from "next";

// The tab reads "C.A.R.E · ELOSTATE"; each section's own layout names itself, e.g. "Pipeline · C.A.R.E · ELOSTATE"
// (2026-12-15). Before, every tab in the module read "ELOSTATE".
export const metadata: Metadata = {
  title: { default: "C.A.R.E", template: "%s · C.A.R.E · ELOSTATE" },
};

/**
 * Layout for every route under /dashboard/care/*.
 *
 * Replaces the default ELOSTATE dashboard sidebar with the Care
 * app shell (own left nav, own product brand, own sub-navigation).
 * The main ELOSTATE shell is still reachable via the "Back to
 * ELOSTATE" footer link in the Care sidebar.
 *
 * This separation matches how every leading support platform
 * (Zendesk, Intercom, Front, HelpScout) treats their product:
 * dedicated chrome, not a tab within a broader app.
 *
 * PRODUCT ACCESS GATE (2026-08-01 — completes the module-based access model, mirroring the sales-coach
 * layout gate, §A21). Only a C.A.R.E member (`is_support_agent`) OR a company admin (CEO/COO/admin) may
 * enter — the EXACT predicate `requireCareAgent` already enforces on every C.A.R.E API. So this changes NO
 * ONE's access: a non-care user's API calls already 403, they just saw a broken CareShell; now they're
 * redirected to /dashboard cleanly instead. Server-side (not a client redirect) so a non-member never sees
 * the shell flash — mirrors the parent dashboard + sales-coach layouts. Demo mode (no Supabase) bypasses.
 * (A care-provisioned pilot account is role='admin' from redeem_pilot_code, so it passes; the module-lock
 * middleware separately confines it to /dashboard/care.)
 *
 * The predicate is NOT inlined — it reuses `deriveCareAccess` (the SAME tested pure gate `requireCareAgent`
 * uses on every C.A.R.E API), so the page + API can't drift and the `isRemoved` case is handled identically.
 */
export default async function CareLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // Module hard-lock (0207): a single-module (care-locked) account can't return to the ELOSTATE hub (the
  // middleware bounces it), so hide CareShell's "Back to ELOSTATE" link for it — mirrors SalesCoachShell.
  let locked = false;
  if (supabaseEnabled) {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (user) {
      const { data: profile } = await supabase
        .from("profiles")
        .select("role, is_support_agent, status, companies(access_module)")
        .eq("id", user.id)
        .maybeSingle();
      const { isAgent } = deriveCareAccess({
        role: (profile?.role as string | null) ?? null,
        isSupportAgent: profile?.is_support_agent as boolean | null | undefined,
        isRemoved: (profile?.status as string | null) === "removed",
      });
      const company = (profile?.companies ?? null) as { access_module?: string | null } | null;
      const lockedBool = !!lockFromPilotModule(company?.access_module ?? null);
      // A LOCKED non-agent must HOLD on an honest in-module screen — redirecting to /dashboard loops forever
      // via the middleware module-lock (ERR_TOO_MANY_REDIRECTS). A non-locked non-agent is safely sent to the
      // hub. (moduleGateDecision is pure + tested; same fix as the sales-coach layout.)
      const gate = moduleGateDecision(isAgent, lockedBool);
      if (gate === "hub") redirect("/dashboard");
      if (gate === "hold") return <ModuleNoAccess module="care" />;
      locked = lockedBool;
    }
  }

  return <CareShell locked={locked}>{children}</CareShell>;
}
