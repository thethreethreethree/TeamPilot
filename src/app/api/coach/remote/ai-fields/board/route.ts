import { NextRequest, NextResponse } from "next/server";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { fetchAllPagedResult } from "@/lib/supabase/paginate";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { notOpenableBy } from "@/lib/coach/remote/revenue/briefAccess";
import { boardCell, replayFields, withoutHiddenAnswers, type AiField, type BoardCell, type FieldEvent } from "@/lib/coach/remote/revenue/aiFields";

/**
 * /api/coach/remote/ai-fields/board — every deal's AI fields for the deal Board (0470; Gong gap C-AI-09: fields as
 * columns and filters).
 *   GET → { available, fields: AiField[] | null, cells: { [dealId]: { [fieldId]: BoardCell } } }
 * Read through the CALLER's client, so RLS gives only the deals they may see (0470's select policy). The current value
 * is the replay (replayFields, §2.2); an AI answer citing a call hidden from this reader is left out, as on the deal.
 * A failed read is a 500, never an empty board that reads as "no answers".
 */
const MISSING = new Set(["PGRST205", "42P01", "42883"]);
type Row = { id: number; prospect_id: string; field_id: string; field_type: FieldEvent["fieldType"]; action: FieldEvent["action"]; value: FieldEvent["value"]; cites: FieldEvent["cites"]; actor_id: string; created_at: string };

export async function GET(req: NextRequest) {
  const limited = rateLimit(req, { id: "remote-ai-fields-board", windowMs: 60_000, max: 60 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const db = callerScopedDb(req) ?? (await createClient());
  const { data: set, error: sErr } = await db.from("deal_ai_fields_current").select("fields").maybeSingle();
  if (sErr) {
    if (MISSING.has(String(sErr.code))) return NextResponse.json({ available: false, fields: null, cells: {} });
    console.error(`[ai-fields-board] list failed company=${ctx.companyId}: ${sErr.message}`);
    return NextResponse.json({ error: "Couldn't load the AI fields." }, { status: 500 });
  }
  if (!set) return NextResponse.json({ available: true, fields: null, cells: {} });
  const fields = set.fields as AiField[];
  // 0566 (review 2026-12-20): only the events the replay still needs (at most three per deal, field and type), so the
  // read grows with deals and fields, not with every fill and edit ever made. Before 0566 is applied the view is
  // missing: the whole history is read as before.
  const read = (source: "deal_ai_field_values_live" | "deal_ai_field_values") =>
    fetchAllPagedResult<Row>(
      (f, t) => db.from(source).select("id, prospect_id, field_id, field_type, action, value, cites, actor_id, created_at").eq("company_id", ctx.companyId).order("id", { ascending: true }).range(f, t),
      { label: `deal AI field values (board, ${source})`, maxRows: 200_000 },
    );
  let { data, error } = await read("deal_ai_field_values_live");
  if (error && MISSING.has(String((error as { code?: string }).code))) ({ data, error } = await read("deal_ai_field_values"));
  if (error) {
    console.error(`[ai-fields-board] values failed company=${ctx.companyId}: ${error.message}`);
    return NextResponse.json({ error: "Couldn't load the AI fields." }, { status: 500 });
  }
  const byDeal = new Map<string, FieldEvent[]>();
  for (const r of (data ?? []) as Row[]) {
    const k = String(r.prospect_id);
    if (!byDeal.has(k)) byDeal.set(k, []);
    byDeal.get(k)!.push({ fieldId: r.field_id, fieldType: r.field_type, action: r.action, value: r.value, cites: r.cites, actorId: r.actor_id, at: r.created_at });
  }
  const views = new Map([...byDeal].map(([id, evs]) => [id, replayFields(evs, fields)]));
  let hidden: Set<string>;
  try {
    hidden = await notOpenableBy(db, createAdminClient(), ctx.userId, [...views.values()].flatMap((vs) => vs.flatMap((v) => (v.ai?.cites ?? []).map((c) => c.sessionId))));
  } catch {
    return NextResponse.json({ error: "Couldn't load the AI fields." }, { status: 500 });
  }
  const cells: Record<string, Record<string, BoardCell>> = {};
  for (const [id, vs] of views) {
    const row: Record<string, BoardCell> = {};
    withoutHiddenAnswers(vs, hidden).forEach((v, i) => {
      const c = boardCell(fields[i]!, v);
      if (c) row[fields[i]!.id] = c;
    });
    if (Object.keys(row).length) cells[id] = row;
  }
  return NextResponse.json({ available: true, fields, cells });
}
