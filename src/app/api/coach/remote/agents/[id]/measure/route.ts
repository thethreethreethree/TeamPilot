import { NextRequest, NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { rateLimit } from "@/lib/api/rateLimit";
import { requireSalesCoachManager } from "@/lib/api/requireSalesCoachManager";
import { fetchAllPagedInResult } from "@/lib/supabase/paginate";
import { briefSteps, measureAgent, WAITING_SKIP, type MeasureRun } from "@/lib/coach/remote/engage/agentMeasure";

/**
 * GET /api/coach/remote/agents/:id/measure?days=30|90 — what followed one agent's runs in the period (Gong gap C-PLAT-07;
 * agentMeasure.ts): its runs and actions, its owner's approvals and declines, what people did with the to-dos it added
 * and the next steps of the briefs it wrote, and where the deals it acted on are now. Counted from the record, no verdict.
 *
 * Managers only (agents are). Everything is read through the CALLER's own client: the agent and its runs (0379's manager
 * policies), decisions (0508), to-dos, briefs and step decisions, deals (prospects' RLS and the reporting tree). So a deal
 * or to-do the reader can't open is counted as not visible, never shown. No call is read. The runs read are bounded
 * (RUN_CAP, newest first); when the period has more, the answer says where it stopped.
 */
const PERIODS = new Set([30, 90]);
const DAY = 86_400_000;
const RUN_CAP = 5_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const limited = rateLimit(req, { id: "agent-measure", windowMs: 60_000, max: 30 });
  if (limited) return limited;
  const mgr = await requireSalesCoachManager(req);
  if (!mgr) return NextResponse.json({ error: "Managers only." }, { status: 403 });
  const { id } = await params;
  if (!UUID.test(id)) return NextResponse.json({ error: "Agent not found." }, { status: 404 });
  const days = Number(req.nextUrl.searchParams.get("days") ?? 90);
  if (!PERIODS.has(days)) return NextResponse.json({ error: "Period must be 30 or 90 days." }, { status: 400 });
  const since = new Date(Date.now() - days * DAY).toISOString();
  const db = (callerScopedDb(req) ?? (await createClient())) as unknown as SupabaseClient;
  const fail = (what: string, msg?: string) => {
    console.error(`[agent-measure] ${what} failed company=${mgr.companyId}: ${msg ?? ""}`);
    return NextResponse.json({ error: "Couldn't count what followed this agent's runs." }, { status: 500 });
  };

  const { data: agent, error: aErr } = await db.from("agents").select("id").eq("id", id).maybeSingle();
  if (aErr) return fail("agent", aErr.message);
  if (!agent) return NextResponse.json({ error: "Agent not found." }, { status: 404 });

  // Newest first, a page at a time, up to RUN_CAP + 1 so "there were more" is known rather than guessed.
  const runs: MeasureRun[] = [];
  for (let from = 0; runs.length <= RUN_CAP; from += 1000) {
    const { data, error } = await db
      .from("agent_runs")
      .select("id, prospect_id, test, ok, skipped, results, approves_run")
      .eq("agent_id", id)
      .gte("created_at", since)
      .order("id", { ascending: false })
      .range(from, Math.min(from + 999, RUN_CAP));
    if (error) return fail("runs", error.message);
    runs.push(...((data ?? []) as MeasureRun[]).map((r) => ({ ...r, results: Array.isArray(r.results) ? r.results : [] })));
    if ((data ?? []).length < 1000) break;
  }
  const capped = runs.length > RUN_CAP;
  const counted = runs.slice(0, RUN_CAP);

  const waitingIds = counted.filter((r) => !r.test && r.skipped === WAITING_SKIP).map((r) => String(r.id));
  const refs = (kind: string) => [...new Set(counted.filter((r) => !r.test && r.skipped === null).flatMap((r) => r.results.filter((a) => a.ok && a.kind === kind && a.ref).map((a) => String(a.ref))))];
  const taskIds = refs("todo");
  const briefIds = refs("brief");
  const dealIds = [...new Set(counted.filter((r) => !r.test && r.skipped === null && r.results.length > 0 && r.prospect_id).map((r) => String(r.prospect_id)))];

  const [decisions, tasks, briefs, steps, deals] = await Promise.all([
    fetchAllPagedInResult<{ run_id: number; decision: string }>(waitingIds, (c, f, t) => db.from("agent_run_decisions").select("run_id, decision").in("run_id", c).order("id").range(f, t), { label: "agent measure decisions" }),
    fetchAllPagedInResult<{ id: string; status: string | null }>(taskIds, (c, f, t) => db.from("tasks").select("id, status").in("id", c).order("id").range(f, t), { label: "agent measure to-dos" }),
    fetchAllPagedInResult<{ id: number; brief: unknown }>(briefIds, (c, f, t) => db.from("deal_briefs").select("id, brief").in("id", c).order("id").range(f, t), { label: "agent measure briefs" }),
    fetchAllPagedInResult<{ id: number; brief_id: number; step: number; decision: string; task_id: string | null; actor_id: string; created_at: string }>(briefIds, (c, f, t) => db.from("deal_step_decisions").select("id, brief_id, step, decision, task_id, actor_id, created_at").in("brief_id", c).order("id").range(f, t), { label: "agent measure step decisions" }),
    fetchAllPagedInResult<{ id: string; status: string }>(dealIds, (c, f, t) => db.from("remote_prospects_current").select("id, status").in("id", c).order("id").range(f, t), { label: "agent measure deals" }),
  ]);
  for (const [what, r] of [["decisions", decisions], ["to-dos", tasks], ["briefs", briefs], ["step decisions", steps], ["deals", deals]] as const) {
    if (r.error) return fail(what, r.error.message);
  }

  const measure = measureAgent({
    runs: counted,
    decisions: decisions.data ?? [],
    taskStatus: new Map((tasks.data ?? []).map((t) => [String(t.id), t.status ?? null])),
    briefs: briefSteps(briefs.data ?? [], steps.data ?? []),
    dealStatus: new Map((deals.data ?? []).map((d) => [String(d.id), String(d.status)])),
  });
  return NextResponse.json({ days, since: since.slice(0, 10), capped, runCap: RUN_CAP, measure });
}
