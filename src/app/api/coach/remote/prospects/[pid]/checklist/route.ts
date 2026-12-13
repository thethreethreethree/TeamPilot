import { NextRequest, NextResponse } from "next/server";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { withStageIds } from "@/lib/coach/remote/revenue/stageIds";

/**
 * GET /api/coach/remote/prospects/:pid/checklist → { stages: [{ id, name, items: [{ id, name, heard }] }] }
 * Gong gap C-DEAL-77 (0482): for each stage in the company's list that carries a checklist, which required trackers have
 * been heard on the deal's calls. The deal must be one this person may see (read through their own client first); the
 * open items come from the database's own rss_stage_missing — the same function its gate uses, consumed, never
 * re-derived (§2.2). Only tracker names and ticks are returned, never a word of a call. Only stages with a checklist
 * are listed; switched-off and draft trackers drop out, as they do from the gate. A failed read is a 500.
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(req: NextRequest, { params }: { params: Promise<{ pid: string }> }) {
  const limited = rateLimit(req, { id: "remote-deal-checklist", windowMs: 60_000, max: 60 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const { pid } = await params;
  if (!UUID.test(pid)) return NextResponse.json({ error: "Deal not found." }, { status: 404 });
  const db = callerScopedDb(req) ?? (await createClient());
  const fail = (what: string, msg: string) => {
    console.error(`[deal-checklist] ${what} failed deal=${pid}: ${msg}`);
    return NextResponse.json({ error: "Couldn't load the stage checklist." }, { status: 500 });
  };

  const { data: deal, error: dErr } = await db.from("remote_prospects_current").select("id").eq("id", pid).maybeSingle();
  if (dErr) return fail("deal", dErr.message);
  if (!deal) return NextResponse.json({ error: "Deal not found." }, { status: 404 });
  const { data: list, error: lErr } = await db.from("deal_stage_list_current").select("stages").maybeSingle();
  if (lErr) return fail("stages", lErr.message);
  const gated = (withStageIds(list?.stages) ?? []).filter((s) => Array.isArray(s.requires) && s.requires.length > 0);
  if (!gated.length) return NextResponse.json({ stages: [] });

  const ids = [...new Set(gated.flatMap((s) => s.requires!))];
  const { data: trackers, error: tErr } = await db.from("keyword_trackers").select("id, name, active, draft").in("id", ids);
  if (tErr) return fail("trackers", tErr.message);
  const live = new Map(((trackers ?? []) as Array<{ id: string; name: string; active: boolean; draft: boolean | null }>).filter((t) => t.active && !t.draft).map((t) => [String(t.id), t.name]));

  const admin = createAdminClient();
  const stages: Array<{ id: string; name: string; items: Array<{ id: string; name: string; heard: boolean }> }> = [];
  for (const s of gated) {
    const { data: missing, error: mErr } = await admin.rpc("rss_stage_missing", { p_prospect: pid, p_label: s.name });
    if (mErr) return fail("missing", mErr.message);
    const open = new Set(((missing ?? []) as string[]).map(String));
    const items = s.requires!.filter((t) => live.has(t)).map((t) => ({ id: t, name: live.get(t)!, heard: !open.has(t) }));
    if (items.length) stages.push({ id: s.id, name: s.name, items });
  }
  return NextResponse.json({ stages });
}
