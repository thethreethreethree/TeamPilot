import { NextRequest, NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { estimateAgentUsage, MIN_ENGINE_CALLS, USAGE_DAYS } from "@/lib/coach/remote/engage/agentUsage";
import { MATCH_CAP, readEngineUse, readTriggerRate } from "@/lib/coach/remote/engage/agentUsageRead";

/**
 * GET /api/coach/remote/agents/usage-estimate?trigger=<json>&actions=brief,notify,… — what the agent being set up would
 * use (Gong gap C-COM-05; agentUsage.ts). Only someone who may make an agent: the database's is_sales_coach_manager(), the
 * same authority the agents insert policy uses, read through the caller's client and taken as its answer (CLAUDE.md §2.2).
 * The engine figures are company AI use the AI usage page shows only to admins; a rep, who cannot make an agent, gets
 * nothing (sweep 2026-12-25). Usage only, never
 * money: AI calls and tokens per run from the company's own metered use, and per month at the busiest same-trigger
 * agent's recent rate. A failed read is a 500, never "uses nothing".
 */
const KINDS = new Set(["brief", "notify", "todo", "webhook", "playbook", "fields", "add_to_flow", "set_category", "on_demand"]);
const DAY = 86_400_000;

export async function GET(req: NextRequest) {
  const limited = rateLimit(req, { id: "agent-usage-estimate", windowMs: 60_000, max: 60 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const rawTrigger = req.nextUrl.searchParams.get("trigger") ?? "";
  const actions = (req.nextUrl.searchParams.get("actions") ?? "").split(",").filter(Boolean);
  let trigger: unknown;
  try {
    trigger = rawTrigger.length <= 2000 ? JSON.parse(rawTrigger) : null;
  } catch {
    trigger = null;
  }
  if (!trigger || typeof trigger !== "object" || Array.isArray(trigger) || typeof (trigger as { kind?: unknown }).kind !== "string" || actions.length > 9 || !actions.every((k) => KINDS.has(k))) {
    return NextResponse.json({ error: "Pick a trigger and actions first." }, { status: 400 });
  }
  const db = (callerScopedDb(req) ?? (await createClient())) as unknown as SupabaseClient;
  const maker = await db.rpc("is_sales_coach_manager");
  if (maker.error) {
    console.error(`[agent-usage-estimate] maker check failed company=${ctx.companyId}: ${maker.error.message}`);
    return NextResponse.json({ error: "Couldn't estimate what this agent would use." }, { status: 500 });
  }
  if (maker.data !== true) return NextResponse.json({ error: "Only a manager or admin can make agents." }, { status: 403 });
  const since = new Date(Date.now() - USAGE_DAYS * DAY).toISOString();
  const [use, rate] = await Promise.all([readEngineUse(ctx.companyId, since), readTriggerRate(db, trigger, since)]);
  if (!use || !rate) {
    console.error(`[agent-usage-estimate] ${!use ? "engine use" : "trigger rate"} read failed company=${ctx.companyId}`);
    return NextResponse.json({ error: "Couldn't estimate what this agent would use." }, { status: 500 });
  }
  return NextResponse.json({
    estimate: estimateAgentUsage({ actions, use, runs: rate.runs }),
    sameTriggerAgents: rate.agents,
    capped: rate.capped,
    rules: { days: USAGE_DAYS, minEngineCalls: MIN_ENGINE_CALLS, matchCap: MATCH_CAP },
  });
}
