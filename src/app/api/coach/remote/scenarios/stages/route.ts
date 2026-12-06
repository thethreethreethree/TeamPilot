import { NextRequest, NextResponse } from "next/server";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { rateLimit } from "@/lib/api/rateLimit";
import { requireSalesCoachManager } from "@/lib/api/requireSalesCoachManager";
import { cleanStageLabel, stageChoices, stageKey, stagesInUse } from "@/lib/coach/remote/stageTraining";

/**
 * /api/coach/remote/scenarios/stages — which pipeline stages each practice scenario is for (training by deal stage,
 * 2026-11-23, migration 0310). Managers only.
 *   GET → { available, tags: [{ scenarioId, label }], stages: string[] } — `stages` are the company's own stage list
 *         (0371) first, then the names already used on its prospects, offered as choices so a tag matches the deals.
 *   PUT { scenarioId, stage, on } → appends a tag/untag event (never an edit, §3.1).
 */
const MISSING = new Set(["PGRST205", "42P01"]);
const NOT_READY = "Training by stage is waiting on database migration 0310.";

export async function GET(req: NextRequest) {
  const limited = rateLimit(req, { id: "remote-scenario-stages", windowMs: 60_000, max: 60 });
  if (limited) return limited;
  const mgr = await requireSalesCoachManager(req);
  if (!mgr) return NextResponse.json({ error: "Managers only." }, { status: 403 });
  // Tags belong to company-wide scenarios (service role, company-pinned). Stage names come from prospects, which are rep
  // data, so they are read through the manager's OWN client: the reporting tree (0273) decides whose names appear.
  // Both reads stop at PostgREST's 1000-row cap; the names are suggestions, so the 1000 most recent prospects suffice.
  const db = callerScopedDb(req) ?? (await createClient());
  const [tags, labels, list] = await Promise.all([
    createAdminClient().from("training_scenario_stages_current").select("scenario_id, stage_label_now").eq("company_id", mgr.companyId).limit(1000),
    db
      .from("remote_prospects_current")
      .select("stage_label")
      .not("stage_label", "is", null)
      .order("created_at", { ascending: false })
      .limit(1000),
    // The company's own stage list (0371), through the manager's client (its RLS pins the company). Optional: a
    // company with none (or before 0371) just gets the names in use.
    db.from("deal_stage_list_current").select("stages").maybeSingle(),
  ]);
  if (tags.error && MISSING.has(String(tags.error.code))) return NextResponse.json({ available: false, reason: NOT_READY });
  if (tags.error || labels.error) {
    console.error(`[scenario-stages] read failed: ${tags.error?.message ?? labels.error?.message}`);
    return NextResponse.json({ error: "Couldn't load the stages." }, { status: 500 });
  }
  return NextResponse.json({
    available: true,
    // 0447: each tag by its stage's name today; two tags that are now the same stage show once.
    tags: [...new Map(((tags.data ?? []) as Array<{ scenario_id: string; stage_label_now: string }>).map((t) => [`${t.scenario_id}|${stageKey(t.stage_label_now)}`, { scenarioId: t.scenario_id, label: t.stage_label_now }])).values()],
    stages: stageChoices(
      list.error ? null : ((list.data?.stages ?? null) as Array<{ name: string }> | null)?.map((x) => x.name) ?? null,
      stagesInUse(((labels.data ?? []) as Array<{ stage_label: string | null }>).map((l) => l.stage_label)),
    ),
  });
}

export async function PUT(req: NextRequest) {
  const limited = rateLimit(req, { id: "remote-scenario-stages-write", windowMs: 60_000, max: 30 });
  if (limited) return limited;
  const mgr = await requireSalesCoachManager(req);
  if (!mgr) return NextResponse.json({ error: "Managers only." }, { status: 403 });
  let b: { scenarioId?: unknown; stage?: unknown; on?: unknown };
  try {
    b = await req.json();
  } catch {
    return NextResponse.json({ error: "Expected a JSON body." }, { status: 400 });
  }
  const scenarioId = typeof b.scenarioId === "string" ? b.scenarioId : "";
  const label = cleanStageLabel(b.stage);
  if (!scenarioId || !label || typeof b.on !== "boolean") return NextResponse.json({ error: "Name a scenario and a stage (up to 60 characters)." }, { status: 400 });
  const admin = createAdminClient();
  const { data: scen, error: sErr } = await admin.from("training_scenarios").select("id, retired_at").eq("company_id", mgr.companyId).eq("id", scenarioId).maybeSingle();
  if (sErr) {
    console.error(`[scenario-stages] scenario read failed: ${sErr.message}`);
    return NextResponse.json({ error: "Couldn't check the scenario." }, { status: 500 });
  }
  if (!scen) return NextResponse.json({ error: "Scenario not found." }, { status: 404 });
  if (b.on && scen.retired_at) return NextResponse.json({ error: "That scenario is retired." }, { status: 409 });
  // 0447: untagging a stage switches off every tag that is now that stage — including one set under its old name before
  // a rename — or that tag would stay on and keep matching deals.
  const labels = [label];
  if (!b.on) {
    const { data: cur, error: cErr } = await admin.from("training_scenario_stages_current").select("stage_label").eq("company_id", mgr.companyId).eq("scenario_id", scenarioId).eq("stage_key_now", stageKey(label));
    if (cErr && !MISSING.has(String(cErr.code))) {
      console.error(`[scenario-stages] tag read failed: ${cErr.message}`);
      return NextResponse.json({ error: "Couldn't save that." }, { status: 500 });
    }
    for (const c of (cur ?? []) as Array<{ stage_label: string }>) if (!labels.some((l) => stageKey(l) === stageKey(c.stage_label))) labels.push(c.stage_label);
  }
  const { error } = await admin.from("training_scenario_stages").insert(labels.map((l) => ({
    company_id: mgr.companyId,
    scenario_id: scenarioId,
    stage_label: l,
    stage_key: stageKey(l),
    is_on: b.on,
    set_by: mgr.userId,
  })));
  if (error) {
    if (MISSING.has(String(error.code))) return NextResponse.json({ error: NOT_READY }, { status: 503 });
    console.error(`[scenario-stages] write failed: ${error.message}`);
    return NextResponse.json({ error: "Couldn't save that." }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
