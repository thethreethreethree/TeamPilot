import { NextRequest, NextResponse } from "next/server";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { readJsonObject } from "@/lib/api/readJsonObject";
import { recordAudit } from "@/lib/audit/recordAudit";
import { AGENT_ACTION_KINDS, parsePolicyInput, parsePolicyRow, readAgentPolicy } from "@/lib/coach/remote/engage/agentPolicy";

/**
 * /api/coach/remote/agents/policy — the company's agent policy (C-PLAT-03).
 * GET — { policy: { blocked, approval, setAt, setBy } | null, canManage, kinds }. Read through the caller's client:
 *       The table lets the company's admins and Sales Coach managers read it. null = no policy (no company limits). A failed
 *       read is a 500, never "no policy".
 * PUT — { blocked, approval }: appends the new policy (a change never overwrites) through the caller's client, so
 *       the table's insert policy decides who may (an active company admin, for their own company, as themselves), plus an
 *       audit row. Answers with the saved policy.
 */
const MISSING = new Set(["PGRST205", "42P01"]);

export async function GET(req: NextRequest) {
  const limited = rateLimit(req, { id: "agent-policy-read", windowMs: 60_000, max: 60 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const db = callerScopedDb(req) ?? (await createClient());
  const policy = await readAgentPolicy(db, ctx.companyId);
  if (policy === "failed") return NextResponse.json({ error: "Couldn't load your company's agent policy." }, { status: 500 });
  return NextResponse.json({ policy, canManage: ctx.isAdmin, kinds: AGENT_ACTION_KINDS });
}

export async function PUT(req: NextRequest) {
  const limited = rateLimit(req, { id: "agent-policy-write", windowMs: 60_000, max: 10 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  let b: { blocked?: unknown; approval?: unknown };
  try {
    b = await readJsonObject(req);
  } catch {
    return NextResponse.json({ error: "Expected a JSON body." }, { status: 400 });
  }
  const parsed = parsePolicyInput(b);
  if ("error" in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 });
  const db = callerScopedDb(req) ?? (await createClient());
  const { data, error } = await db
    .from("company_agent_policies")
    .insert({ company_id: ctx.companyId, blocked_actions: parsed.blocked, approval_actions: parsed.approval, set_by: ctx.userId })
    .select("blocked_actions, approval_actions, set_by, created_at")
    .single();
  if (error || !data) {
    if (error?.code === "42501") return NextResponse.json({ error: "Only a company admin can set the agent policy." }, { status: 403 });
    if (MISSING.has(String(error?.code))) return NextResponse.json({ error: "The agent policy isn't switched on on this server yet." }, { status: 503 });
    if (error?.code === "23514") return NextResponse.json({ error: "One of those actions isn't an agent action, or is both not allowed and waiting." }, { status: 400 });
    console.error(`[agent-policy] write failed company=${ctx.companyId}: ${error?.message}`);
    return NextResponse.json({ error: "Couldn't save the agent policy." }, { status: 500 });
  }
  await recordAudit(createAdminClient(), {
    companyId: ctx.companyId,
    actorId: ctx.userId,
    action: "agent_policy.set",
    objectType: "company",
    objectId: ctx.companyId,
    meta: { blocked: parsed.blocked, approval: parsed.approval },
  });
  return NextResponse.json({ policy: parsePolicyRow(data as Parameters<typeof parsePolicyRow>[0]) });
}
