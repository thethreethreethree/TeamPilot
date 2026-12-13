import { randomUUID } from "node:crypto";
import { fetchAllPagedResult } from "@/lib/supabase/paginate";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { readBody } from "@/lib/api/validate";

/**
 * /api/coach/remote/engage/templates — the email template, snippet and call script library (0466, 0475; Gong gaps
 * C-ENG-18, C-ENG-53).
 *   GET → { templates: [{ id, kind, name, subject, body, persona, isCompany, mine, updatedAt }] } — the caller's own and the
 *        company's, by name. A failed read is a 500, never an empty library.
 *   POST { action: "save", id?, kind, name, subject?, persona?, body, isCompany } → { id } — a new template (no id) or a new
 *        version of one (id). POST { action: "remove", id } → takes it off the list (an appended row; nothing deleted).
 * Every write goes through the caller's client: 0466's insert policy decides (company templates: managers; a version
 * keeps the first row's owner, kind and personal/company choice), and its refusal is said in words.
 */
const Save = z.object({
  action: z.literal("save"),
  id: z.string().uuid().optional(),
  kind: z.enum(["template", "snippet", "script"]),
  name: z.string().trim().min(1).max(80),
  subject: z.string().trim().max(200).optional(),
  /** 0475: only a call script has one — who it is for, by role or title. Empty means anyone. */
  persona: z.string().trim().max(80).optional(),
  body: z.string().trim().min(1).max(5000),
  isCompany: z.boolean(),
});
const Remove = z.object({ action: z.literal("remove"), id: z.string().uuid() });
const Body = z.discriminatedUnion("action", [Save, Remove]);
type Row = { template_id: string; owner_id: string; kind: "template" | "snippet" | "script"; is_company: boolean; name: string; subject: string | null; body: string; updated_at: string; persona: string | null };

export async function GET(req: NextRequest) {
  const limited = rateLimit(req, { id: "engage-templates-read", windowMs: 60_000, max: 120 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const db = callerScopedDb(req) ?? (await createClient());
  // Every template the caller may see, paged (review 2026-12-14): a 500 cap dropped the rest alphabetically with no
  // warning, and a name tie made which rows dropped unstable. template_id ends the order.
  const { data, error } = await fetchAllPagedResult<Row>(
    (f, t) => db.from("email_templates_current").select("template_id, owner_id, kind, is_company, name, subject, body, updated_at, persona").order("name").order("template_id").range(f, t),
    { label: "engage templates", maxRows: 20_000 },
  );
  if (error) {
    console.error(`[templates] read failed company=${ctx.companyId}: ${error.message}`);
    return NextResponse.json({ error: "Couldn't load the templates." }, { status: 500 });
  }
  return NextResponse.json({
    templates: ((data ?? []) as Row[]).map((t) => ({ id: t.template_id, kind: t.kind, name: t.name, subject: t.subject, body: t.body, persona: t.persona ?? null, isCompany: t.is_company, mine: t.owner_id === ctx.userId, updatedAt: t.updated_at })),
  });
}

export async function POST(req: NextRequest) {
  const limited = rateLimit(req, { id: "engage-templates-write", windowMs: 60_000, max: 30 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const body = await readBody(req, Body);
  if (body instanceof NextResponse) return body;
  const db = callerScopedDb(req) ?? (await createClient());
  // An existing template: its current row (through the caller's client — one they can't see is "not found"), whose
  // owner, kind and personal/company choice the new version must keep.
  let cur: Row | null = null;
  if (body.id) {
    const { data, error } = await db.from("email_templates_current").select("template_id, owner_id, kind, is_company, name, subject, body, updated_at, persona").eq("template_id", body.id).maybeSingle();
    if (error) {
      console.error(`[templates] read failed company=${ctx.companyId}: ${error.message}`);
      return NextResponse.json({ error: "Couldn't save the template." }, { status: 500 });
    }
    if (!data) return NextResponse.json({ error: "That template isn't there any more." }, { status: 404 });
    cur = data as Row;
  }
  if (body.action === "save" && cur && (cur.kind !== body.kind || cur.is_company !== body.isCompany)) {
    return NextResponse.json({ error: "A template keeps its kind and who it's shared with. Make a new one instead." }, { status: 400 });
  }
  const id = body.id ?? randomUUID();
  const row: Record<string, unknown> =
    body.action === "remove"
      ? { template_id: id, company_id: ctx.companyId, owner_id: cur!.owner_id, actor_id: ctx.userId, kind: cur!.kind, is_company: cur!.is_company, name: cur!.name, subject: null, body: null, persona: null, removed: true }
      : { template_id: id, company_id: ctx.companyId, owner_id: cur?.owner_id ?? ctx.userId, actor_id: ctx.userId, kind: body.kind, is_company: body.isCompany, name: body.name, subject: body.kind === "template" ? body.subject ?? "" : null, persona: body.kind === "script" && body.persona ? body.persona : null, body: body.body, removed: false };
  const { error } = await db.from("email_templates").insert(row);
  if (error) {
    if (error.code === "42501") return NextResponse.json({ error: body.action === "save" && body.isCompany ? "Only a manager or admin can make or change a company template." : "Only the person who made this template can change it." }, { status: 403 });
    console.error(`[templates] ${body.action} failed company=${ctx.companyId}: ${error.message}`);
    return NextResponse.json({ error: "Couldn't save the template." }, { status: 500 });
  }
  return NextResponse.json({ ok: true, id });
}
