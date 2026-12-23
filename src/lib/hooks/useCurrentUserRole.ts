"use client";

import { useEffect, useState } from "react";
import { createClient, supabaseEnabled } from "@/lib/supabase/client";
import { isSalesCoachManager } from "@/lib/coach/v5/skillAccess";
import { isAdminRole } from "@/lib/roles";

/**
 * useCurrentUserRole — returns the current user's company-level role
 * from the profiles table. Returns `null` while loading or when
 * unauthenticated.
 *
 * Values: any org-tier role (roles.ts) — 'admin' (onboarding) / 'CEO' / 'CFO' / 'COO' / 'VP' /
 * 'Director' / 'Manager' / 'Supervisor' / 'Lead' / 'Member' — or null while loading / unauthenticated.
 *
 * Why this exists: several surfaces (chat detail page, settings,
 * admin readouts) need to know whether the viewer is a company-level
 * admin. Without this, per-topic role checks ignore the fact that a
 * company CEO/COO/admin should have admin powers on every topic in
 * their company — the bug Darren flagged where John couldn't see the
 * admin chip row on Development LAB even though he created it.
 */
export function useCurrentUserRole(): string | null {
  const [role, setRole] = useState<string | null>(null);

  useEffect(() => {
    if (!supabaseEnabled) return;
    const supabase = createClient();
    let cancelled = false;
    void (async () => {
      const { data: auth } = await supabase.auth.getUser();
      if (!auth.user) return;
      const { data: profile } = await supabase
        .from("profiles")
        .select("role")
        .eq("id", auth.user.id)
        .maybeSingle();
      if (!cancelled) setRole(profile?.role ?? null);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  return role;
}

/**
 * isCompanyAdminRole — predicate. True when the given role gives the holder admin
 * powers across the entire company (every topic, every task, every surface).
 *
 * Delegates to the CANONICAL isAdminRole / ADMIN_ROLES (@/lib/roles), which authors
 * the company-admin set once (A13). Previously this held its own duplicate
 * {CEO,COO,admin} Set — a second copy of a security gate that could drift from the
 * canonical one. Kept as a named alias since callers import it by this name.
 */
export function isCompanyAdminRole(role: string | null | undefined): boolean {
  return isAdminRole(role);
}

/**
 * useIsSalesCoachManager — client predicate for the Sales Coach MANAGER surfaces
 * (Team, Coach Assessment). Delegates to the SAME pure predicate the server gate
 * and routes use — isSalesCoachManager (src/lib/coach/v5/skillAccess.ts) — so the
 * nav's notion of "manager" can never drift from the actual access gate (A13:
 * author the vocabulary once).
 *
 * Returns `false` while loading / unauthenticated — the SAFE default for nav
 * gating (hide manager-only items until the viewer is confirmed a manager, so a
 * rep never sees a nav item that would bounce them; AMD-006 L3).
 */
export function useIsSalesCoachManager(): boolean {
  const [isManager, setIsManager] = useState(false);

  useEffect(() => {
    if (!supabaseEnabled) return;
    const supabase = createClient();
    let cancelled = false;
    void (async () => {
      const { data: auth } = await supabase.auth.getUser();
      if (!auth.user) return;
      const { data: profile } = await supabase
        .from("profiles")
        .select("role, sales_coach_role")
        .eq("id", auth.user.id)
        .maybeSingle();
      if (cancelled) return;
      // Reuse the canonical gate (company_id is unused by the manager check — it's role-only).
      setIsManager(
        isSalesCoachManager({
          role: (profile?.role as string | null) ?? null,
          sales_coach_role: (profile?.sales_coach_role as string | null) ?? null,
          company_id: null,
        })
      );
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  return isManager;
}

/**
 * useRemoteLeadState — whether the viewer leads in Remote Sales (a Sales Coach manager by the same canonical gate, or a
 * company admin), with `null` while loading. For a decision that MOVES someone (the Coaching landing redirect,
 * 2026-12-13). useIsSalesCoachManager's `false`-while-loading is right for hiding a nav item but would send a manager
 * to the rep's page before their role arrived. One read; the predicates are the shared ones (§2.2).
 *
 * `"unknown"` when the role could not be read (no signed-in user returned, a failed read, a thrown call). It used to
 * answer `true` so no one was moved, but managers now land on Team and get the manager tabs, so `true` on a failure
 * sent a rep to a "Managers only" board with manager tabs; and a missing user never answered at all, leaving the tab
 * bar empty (cross-examination 2026-12-24, C4/C5). Callers treat `"unknown"` like a rep: every rep page is open to
 * everyone, and nothing a manager needs is lost beyond a reload. Demo mode (no Supabase) answers `"unknown"` too.
 */
export type RemoteLeadState = boolean | "unknown" | null;

export function useRemoteLeadState(): RemoteLeadState {
  // Demo mode has no role to read: "unknown" at once, not `null` forever, or the module's address waited on it and
  // rendered nothing (cross-examination round 2, 2026-12-24).
  const [leads, setLeads] = useState<RemoteLeadState>(supabaseEnabled ? null : "unknown");
  useEffect(() => {
    if (!supabaseEnabled) return;
    const supabase = createClient();
    let cancelled = false;
    void (async () => {
      try {
        const { data: auth } = await supabase.auth.getUser();
        if (cancelled) return;
        if (!auth.user) return setLeads("unknown");
        const { data: profile, error } = await supabase.from("profiles").select("role, sales_coach_role").eq("id", auth.user.id).maybeSingle();
        if (cancelled) return;
        if (error) return setLeads("unknown");
        const role = (profile?.role as string | null) ?? null;
        setLeads(isSalesCoachManager({ role, sales_coach_role: (profile?.sales_coach_role as string | null) ?? null, company_id: null }) || isCompanyAdminRole(role));
      } catch {
        if (!cancelled) setLeads("unknown");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);
  return leads;
}
