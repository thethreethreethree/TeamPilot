import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { readBody } from "@/lib/api/validate";
import { MAX_FIELDS, parseFieldList } from "@/lib/coach/remote/revenue/aiFields";

/**
 * /api/coach/remote/ai-fields — the company's own AI fields on deals (0470; Gong gap C-AI-09).
 *   GET → { available, fields: AiField[] | null } — null when the company has none yet; available false before 0470.
 *   POST { fields } → the company's list from now on. A field sent with its id keeps its answers on every deal; one
 *        without gets a new id. An admin or Sales Coach manager: 0470's insert policy is the gate; its CHECK
 *        (rss_valid_ai_fields) the rule, mirrored by parseFieldList so the person reads why in words.
 */
const MISSING = new Set(["PGRST205", "42P01", "42883"]);
const Body = z.object({ fields: z.array(z.unknown()).min(1).max(MAX_FIELDS) });

export async function GET(req: NextRequest) {
  const limited = rateLimit(req, { id: "remote-ai-fields-read", windowMs: 60_000, max: 120 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const db = callerScopedDb(req) ?? (await createClient());
  const { data, error } = await db.from("deal_ai_fields_current").select("fields").maybeSingle();
  if (error) {
    if (MISSING.has(String(error.code))) return NextResponse.json({ available: false, fields: null });
    console.error(`[ai-fields] read failed company=${ctx.companyId}: ${error.message}`);
    return NextResponse.json({ error: "Couldn't load the AI fields." }, { status: 500 });
  }
  return NextResponse.json({ available: true, fields: data?.fields ?? null });
}

export async function POST(req: NextRequest) {
  const limited = rateLimit(req, { id: "remote-ai-fields-write", windowMs: 60_000, max: 20 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const body = await readBody(req, Body);
  if (body instanceof NextResponse) return body;
  const parsed = parseFieldList(body.fields);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
  const db = callerScopedDb(req) ?? (await createClient());
  const { error } = await db.from("deal_ai_field_sets").insert({ company_id: ctx.companyId, fields: parsed.fields, actor_id: ctx.userId });
  if (error) {
    if (error.code === "42501") return NextResponse.json({ error: "Only a manager or admin can change the AI fields." }, { status: 403 });
    if (MISSING.has(String(error.code))) return NextResponse.json({ error: "AI fields are waiting on database migration 0470." }, { status: 503 });
    console.error(`[ai-fields] save failed company=${ctx.companyId}: ${error.message}`);
    return NextResponse.json({ error: "Couldn't save the AI fields." }, { status: 500 });
  }
  return NextResponse.json({ ok: true, fields: parsed.fields });
}
