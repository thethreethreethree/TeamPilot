import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { readBody } from "@/lib/api/validate";
import { fetchAllPagedResult } from "@/lib/supabase/paginate";
import { stageConversion, type StageEvent } from "@/lib/coach/remote/revenue/stageConversion";

/**
 * POST /api/coach/remote/stage-conversion { ids } — of the deals in view, how many that reached each stage went on to a
 * later one or were won (revenue Phase 13c; Gong F23.7). The deals are the ones the pipeline is showing (its "Whose
 * pipeline"); their stage events are read through the CALLER's client, so a deal they can't see adds nothing. Counted
 * from the deals' own event log (stageConversion.ts), ordered by the company's stage list when it has one.
 */
const Body = z.object({ ids: z.array(z.string().uuid()).max(3000) });

export async function POST(req: NextRequest) {
  const limited = rateLimit(req, { id: "remote-stage-conversion", windowMs: 60_000, max: 30 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const body = await readBody(req, Body);
  if (body instanceof NextResponse) return body;
  const db = callerScopedDb(req) ?? (await createClient());
  const ids = [...new Set(body.ids)];
  const events: StageEvent[] = [];
  for (let i = 0; i < ids.length; i += 150) {
    const r = await fetchAllPagedResult<StageEvent & { id: number }>((from, to) => db.from("remote_prospect_events_now").select("id, prospect_id, value, created_at").eq("kind", "stage").in("prospect_id", ids.slice(i, i + 150)).order("id").range(from, to), { label: "stage events" });
    if (r.error) {
      console.error(`[stage-conversion] read failed company=${ctx.companyId}: ${r.error.message}`);
      return NextResponse.json({ error: "Couldn't count the stages." }, { status: 500 });
    }
    events.push(...(r.data ?? []));
  }
  const { data: list, error: lErr } = await db.from("deal_stage_list_current").select("stages").maybeSingle();
  if (lErr) {
    console.error(`[stage-conversion] stage list read failed company=${ctx.companyId}: ${lErr.message}`);
    return NextResponse.json({ error: "Couldn't count the stages." }, { status: 500 });
  }
  const stages = Array.isArray((list as { stages?: unknown } | null)?.stages) ? ((list as { stages: Array<{ name: string; kind?: string }> }).stages) : null;
  return NextResponse.json({ rows: stageConversion(events, stages), ordered: stages ? "list" : "first_seen" });
}
