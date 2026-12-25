import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import { fetchAllPagedResult } from "@/lib/supabase/paginate";
import { ACTION_ENGINE, triggerKey, type EngineUse } from "./agentUsage";

/**
 * The reads behind an agent's usage estimate (C-COM-05; agentUsage.ts counts). No paid call, no write.
 *
 * Engine use: the company's own metered AI use of the four engines agent steps call, from rss_ai_usage_by_month (0403,
 * service role only, pinned to the company). Only those four engines' call counts and token sums leave this helper,
 * and the route turns them into per-call averages: never the company's other features or its totals.
 *
 * Trigger rate: through the CALLER's client (the agents and runs they may see): the agents with this same trigger, and
 * the runs of each over the window, not tests and not the run that carries out an approval. The busiest one is the
 * rate (two agents with one trigger both fire on each event, so adding them would count an event twice). At most
 * MATCH_CAP matching agents are counted, the newest first, and the answer says when it stopped there.
 */
export const MATCH_CAP = 20;
const ENGINES: readonly string[] = Object.values(ACTION_ENGINE);

export async function readEngineUse(companyId: string, sinceIso: string): Promise<Map<string, EngineUse> | null> {
  const admin = createAdminClient();
  type Row = { engine: string; calls: number | string; input_tokens: number | string | null; output_tokens: number | string | null };
  const r = await fetchAllPagedResult<Row>((from, to) => admin.rpc("rss_ai_usage_by_month", { p_company: companyId, p_from: sinceIso }).order("month").order("engine").range(from, to), { label: "agent usage engines" });
  if (r.error) return null;
  const out = new Map<string, EngineUse>();
  for (const row of r.data ?? []) {
    if (!ENGINES.includes(row.engine)) continue;
    const u = out.get(row.engine) ?? { calls: 0, inputTokens: 0, outputTokens: 0 };
    u.calls += Number(row.calls) || 0;
    u.inputTokens += Number(row.input_tokens) || 0;
    u.outputTokens += Number(row.output_tokens) || 0;
    out.set(row.engine, u);
  }
  return out;
}

export async function readTriggerRate(db: SupabaseClient, trigger: unknown, sinceIso: string): Promise<{ runs: number | null; agents: number; capped: boolean } | null> {
  const agents = await fetchAllPagedResult<{ id: string; trigger: unknown }>(
    (from, to) => db.from("agents").select("id, trigger").order("created_at", { ascending: false }).order("id", { ascending: false }).range(from, to),
    { label: "agent usage agents", maxRows: 5_000 },
  );
  if (agents.error) return null;
  const want = triggerKey(trigger);
  const same = (agents.data ?? []).filter((a) => triggerKey(a.trigger) === want);
  if (!same.length) return { runs: null, agents: 0, capped: false };
  let busiest = 0;
  for (const a of same.slice(0, MATCH_CAP)) {
    const { count, error } = await db.from("agent_runs").select("id", { count: "exact", head: true }).eq("agent_id", a.id).eq("test", false).is("approves_run", null).gte("created_at", sinceIso);
    if (error) return null;
    busiest = Math.max(busiest, count ?? 0);
  }
  return { runs: busiest, agents: same.length, capped: same.length > MATCH_CAP };
}
