import { NextResponse } from "next/server";
import { requireCareAgent, deriveCareAccess } from "@/lib/api/careAgentAuth";
import { byOrgRank } from "@/lib/roles";
import { fetchAllPagedResult } from "@/lib/supabase/paginate";

/**
 * GET /api/care/agent/team
 *
 * Slim agent roster for assignment UI. Any support agent (or
 * company admin) can call this — it's not sensitive data, just
 * the list of teammates a conversation can be handed off to.
 * The fuller GET /api/care/agent/settings/agents stays
 * admin-only for the agent-management surface (presence,
 * load, channels, max_concurrent edits).
 *
 * Shape — kept minimal so the consumer can render a dropdown
 * without any further filtering:
 *   { agents: [{ id, fullName, isSupportAgent, role }, ...] }
 *
 * Lists only the people who may actually hold a conversation, by the one
 * access verdict (deriveCareAccess, §2.2): support agents and admins
 * (CEO/COO/admin are agents by that verdict, so a leader can still take a
 * conversation personally), never a removed member. Listing everyone let an
 * agent hand a customer to someone with no C.A.R.E access, or to a removed
 * member, and the assign call then failed or the customer waited on nobody.
 * A failed read is a 500 (the inbox keeps its previous roster), never an
 * empty team.
 */
export async function GET() {
  const auth = await requireCareAgent();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  if (!auth.companyId) {
    return NextResponse.json(
      { error: "Complete onboarding first." },
      { status: 403 }
    );
  }
  // Paged (2026-12-16): one read stopped at 1000 members.
  const companyId = auth.companyId;
  const { data: profiles, error } = await fetchAllPagedResult(
    (from, to) =>
      auth.sb
        .from("profiles")
        .select("id, full_name, role, is_support_agent, status")
        .eq("company_id", companyId)
        .order("full_name", { ascending: true })
        .order("id", { ascending: true })
        .range(from, to),
    { label: "care team" },
  );
  if (error) {
    return NextResponse.json({ error: "Couldn't load the team." }, { status: 500 });
  }
  const eligible = (profiles ?? []).filter(
    (r) =>
      deriveCareAccess({
        role: (r.role as string | null) ?? null,
        isSupportAgent: r.is_support_agent as boolean | null,
        isRemoved: (r.status as string | null) === "removed",
      }).isAgent
  );
  // Order the roster TOP-TO-BOTTOM by org rank (C-Suite → Frontline), then A→Z within a tier (founder 2026-08-29).
  const ordered = [...eligible].sort(
    byOrgRank((r) => r.role as string | null, (r) => r.full_name as string | null)
  );
  return NextResponse.json({
    agents: ordered.map((r) => ({
      id: r.id as string,
      fullName: (r.full_name as string | null) ?? null,
      role: (r.role as string | null) ?? null,
      isSupportAgent: !!r.is_support_agent,
    })),
  });
}
