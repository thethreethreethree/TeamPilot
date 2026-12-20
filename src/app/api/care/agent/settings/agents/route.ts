import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { readBody } from "@/lib/api/validate";
import { requireCareAgent } from "@/lib/api/careAgentAuth";
import { createAdminClient } from "@/lib/supabase/admin";
import { OPEN_CONVERSATION_STATUSES } from "@/lib/data/care";
import { byOrgRank } from "@/lib/roles";
import { fetchAllPaged, fetchAllPagedResult } from "@/lib/supabase/paginate";

async function requireCompanyAdmin() {
  const auth = await requireCareAgent();
  if (!auth.ok) {
    return { error: auth.error, status: auth.status } as const;
  }
  if (!auth.isAdmin || !auth.companyId) {
    return { error: "Company admin only.", status: 403 as const } as const;
  }
  return { sb: auth.sb, companyId: auth.companyId };
}

export async function GET() {
  const ctx = await requireCompanyAdmin();
  if ("error" in ctx) {
    return NextResponse.json({ error: ctx.error }, { status: ctx.status });
  }
  // Every read here fails loud (500). Before, a failed read showed an empty roster, or every agent as
  // offline with zero load, and the admin would act on that false picture.
  const [profRes, stateRes] = await Promise.all([
    // Paged (2026-12-16): one read stopped at 1000 members.
    fetchAllPagedResult(
      (from, to) =>
        ctx.sb
          .from("profiles")
          .select("id, full_name, role, is_support_agent, status")
          .eq("company_id", ctx.companyId)
          .order("full_name", { ascending: true })
          .order("id", { ascending: true })
          .range(from, to),
      { label: "care agents roster" },
    ),
    ctx.sb
      .from("care_agent_state")
      .select("agent_id, status, max_concurrent, channels, last_seen_at")
      .eq("company_id", ctx.companyId),
  ]);
  if (profRes.error || stateRes.error) {
    return NextResponse.json({ error: "Couldn't load the agents." }, { status: 500 });
  }
  // A removed member is not someone the admin can make an agent; they stay off the roster.
  const profiles = (profRes.data ?? []).filter((r) => (r.status as string | null) !== "removed");
  type StateRow = {
    agent_id: string;
    status: string;
    max_concurrent: number;
    channels: string[];
    last_seen_at: string;
  };
  const stateByAgent = new Map<string, StateRow>();
  for (const s of (stateRes.data ?? []) as StateRow[]) {
    stateByAgent.set(s.agent_id, s);
  }

  // Current open load per agent: every open conversation in the company, paged (a single read capped at
  // 1000 rows under-counted a busy team, and a long .in() of agent ids could exceed the URL limit).
  const loadByAgent = new Map<string, number>();
  let convs: Array<{ assigned_agent_id: string | null }>;
  try {
    convs = await fetchAllPaged<{ assigned_agent_id: string | null }>(
      (from, to) =>
        ctx.sb
          .from("support_conversations")
          .select("id, assigned_agent_id")
          .eq("company_id", ctx.companyId)
          .not("assigned_agent_id", "is", null)
          .in("status", OPEN_CONVERSATION_STATUSES)
          .order("id", { ascending: true })
          .range(from, to),
      { label: "agent load" }
    );
  } catch {
    return NextResponse.json({ error: "Couldn't load the agents." }, { status: 500 });
  }
  for (const c of convs) {
    const id = c.assigned_agent_id;
    if (!id) continue;
    loadByAgent.set(id, (loadByAgent.get(id) ?? 0) + 1);
  }

  // Order the roster TOP-TO-BOTTOM by org rank (C-Suite → Frontline), then A→Z within a tier (founder 2026-08-29).
  const orderedProfiles = [...profiles].sort(
    byOrgRank((r) => r.role as string | null, (r) => r.full_name as string | null)
  );
  return NextResponse.json({
    agents: orderedProfiles.map((r) => {
      const id = r.id as string;
      const state = stateByAgent.get(id);
      return {
        id,
        fullName: (r.full_name as string | null) ?? null,
        role: (r.role as string | null) ?? null,
        isSupportAgent: !!r.is_support_agent,
        presence: state
          ? {
              status: state.status as "online" | "away" | "offline",
              maxConcurrent: state.max_concurrent,
              channels: state.channels ?? [],
              lastSeenAt: state.last_seen_at,
              currentLoad: loadByAgent.get(id) ?? 0,
            }
          : null,
      };
    }),
  });
}

const Body = z.object({
  id: z.string().uuid(),
  isSupportAgent: z.boolean(),
});

export async function POST(req: NextRequest) {
  const ctx = await requireCompanyAdmin();
  if ("error" in ctx) {
    return NextResponse.json({ error: ctx.error }, { status: ctx.status });
  }
  const body = await readBody(req, Body);
  if (body instanceof NextResponse) return body;
  // Service-role write, gated by requireCompanyAdmin above and scoped to the
  // admin's own company. Two reasons it must be service-role, not ctx.sb:
  //  1. is_support_agent is a privileged column frozen against direct
  //     authenticated writes by the 0090 guard trigger; the user client would
  //     be rejected.
  //  2. The self-only RLS UPDATE policy on profiles (0001) would otherwise let
  //     an admin toggle only their OWN row, never a teammate's — the exact
  //     admin-manages-team action this route exists for.
  const admin = createAdminClient();
  const { data: changed, error } = await admin
    .from("profiles")
    .update({ is_support_agent: body.isSupportAgent })
    .eq("id", body.id)
    .eq("company_id", ctx.companyId)
    .select("id");
  if (error) {
    return NextResponse.json(
      { error: "Could not update the agent." },
      { status: 500 }
    );
  }
  // Nobody by that id in this company (removed meanwhile, or a stale list): say so instead of "Agent activated"
  // (review 2026-12-21).
  if (!changed || changed.length === 0) {
    return NextResponse.json({ error: "That person isn't on your team anymore. Refresh the list." }, { status: 404 });
  }
  return NextResponse.json({ ok: true });
}
