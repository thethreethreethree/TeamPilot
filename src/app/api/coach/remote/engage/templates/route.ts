import { randomUUID } from "node:crypto";
import { fetchAllPagedResult } from "@/lib/supabase/paginate";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { readBody } from "@/lib/api/validate";
import { isMissingColumnError } from "@/lib/coach/v5/migrationGuard";
import { collateralLink } from "@/lib/coach/remote/engage/collateral";

/**
 * /api/coach/remote/engage/templates — the email template, snippet, call script and collateral library (0466, 0475,
 * 0596; Gong gaps C-ENG-18, C-ENG-53, C-ENAB-43).
 *   GET → { templates: [{ id, kind, name, subject, body, persona, linkUrl, isCompany, mine, updatedAt }] } — the caller's
 *        own and the company's, by name. A failed read is a 500, never an empty library.
 *   POST { action: "save", id?, kind, name, subject?, persona?, linkUrl?, body, isCompany } → { id } — a new template (no
 *        id) or a new version of one (id). POST { action: "remove", id } → takes it off the list (an appended row).
 * 0596: collateral (a deck or one-pager) is a name, an https link and a line on when to send it. Until 0596 is applied
 * the list is read without links and a collateral save is refused in words (never a broken library).
 * Every write goes through the caller's client: 0466's insert policy decides (company templates: managers; a version
 * keeps the first row's owner, kind and personal/company choice), and its refusal is said in words.
 */
const Save = z.object({
  action: z.literal("save"),
  id: z.string().uuid().optional(),
  kind: z.enum(["template", "snippet", "script", "collateral"]),
  name: z.string().trim().min(1).max(80),
  subject: z.string().trim().max(200).optional(),
  /** 0475: only a call script has one — who it is for, by role or title. Empty means anyone. */
  persona: z.string().trim().max(80).optional(),
  /** 0596: only collateral has one — the deck or one-pager, wherever the company keeps it. */
  linkUrl: z.string().trim().max(2000).optional(),
  body: z.string().trim().min(1).max(5000),
  isCompany: z.boolean(),
});
const Remove = z.object({ action: z.literal("remove"), id: z.string().uuid() });
const Body = z.discriminatedUnion("action", [Save, Remove]);
type Row = { template_id: string; owner_id: string; kind: "template" | "snippet" | "script" | "collateral"; is_company: boolean; name: string; subject: string | null; body: string; updated_at: string; persona: string | null; link_url?: string | null };
/** The current-list read, with the 0596 link or (before 0596 is applied) without it. Literal selects, so each is typed. */
const selectCurrent = (q: ReturnType<Awaited<ReturnType<typeof createClient>>["from"]>, withLink: boolean) =>
  withLink
    ? q.select("template_id, owner_id, kind, is_company, name, subject, body, updated_at, persona, link_url")
    : q.select("template_id, owner_id, kind, is_company, name, subject, body, updated_at, persona");


export async function GET(req: NextRequest) {
  const limited = rateLimit(req, { id: "engage-templates-read", windowMs: 60_000, max: 120 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const db = callerScopedDb(req) ?? (await createClient());
  // Every template the caller may see, paged (review 2026-12-14): a 500 cap dropped the rest alphabetically with no
  // warning, and a name tie made which rows dropped unstable. template_id ends the order.
  const read = (withLink: boolean) =>
    fetchAllPagedResult<Row>(
      (f, t) => selectCurrent(db.from("email_templates_current"), withLink).order("name").order("template_id").range(f, t),
      { label: "engage templates", maxRows: 20_000 },
    );
  let { data, error } = await read(true);
  // Before 0596 the view has no link_url: the library is read without it (A34), never refused.
  if (error && isMissingColumnError(error, "link_url")) ({ data, error } = await read(false));
  if (error) {
    console.error(`[templates] read failed company=${ctx.companyId}: ${error.message}`);
    return NextResponse.json({ error: "Couldn't load the templates." }, { status: 500 });
  }
  return NextResponse.json({
    templates: ((data ?? []) as Row[]).map((t) => ({ id: t.template_id, kind: t.kind, name: t.name, subject: t.subject, body: t.body, persona: t.persona ?? null, linkUrl: t.link_url ?? null, isCompany: t.is_company, mine: t.owner_id === ctx.userId, updatedAt: t.updated_at })),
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
    const one = (withLink: boolean) => selectCurrent(db.from("email_templates_current"), withLink).eq("template_id", body.id!).maybeSingle();
    let { data, error } = await one(true);
    if (error && isMissingColumnError(error, "link_url")) ({ data, error } = await one(false));
    if (error) {
      console.error(`[templates] read failed company=${ctx.companyId}: ${error.message}`);
      return NextResponse.json({ error: "Couldn't save the template." }, { status: 500 });
    }
    if (!data) return NextResponse.json({ error: "That template isn't there any more." }, { status: 404 });
    cur = data as unknown as Row;
  }
  if (body.action === "save" && cur && (cur.kind !== body.kind || cur.is_company !== body.isCompany)) {
    return NextResponse.json({ error: "A template keeps its kind and who it's shared with. Make a new one instead." }, { status: 400 });
  }
  const link = body.action === "save" && body.kind === "collateral" ? collateralLink(body.linkUrl) : null;
  if (body.action === "save" && body.kind === "collateral" && !link) {
    return NextResponse.json({ error: "Collateral needs a link that starts with https://, with no spaces." }, { status: 400 });
  }
  const id = body.id ?? randomUUID();
  const row: Record<string, unknown> =
    body.action === "remove"
      ? { template_id: id, company_id: ctx.companyId, owner_id: cur!.owner_id, actor_id: ctx.userId, kind: cur!.kind, is_company: cur!.is_company, name: cur!.name, subject: null, body: null, persona: null, removed: true }
      : { template_id: id, company_id: ctx.companyId, owner_id: cur?.owner_id ?? ctx.userId, actor_id: ctx.userId, kind: body.kind, is_company: body.isCompany, name: body.name, subject: body.kind === "template" ? body.subject ?? "" : null, persona: body.kind === "script" && body.persona ? body.persona : null, body: body.body, removed: false, ...(link ? { link_url: link } : {}) };
  const { error } = await db.from("email_templates").insert(row);
  if (error) {
    if (link && isMissingColumnError(error, "link_url")) {
      console.error(`[templates] collateral save before 0596 company=${ctx.companyId}: ${error.message}`);
      return NextResponse.json({ error: "Collateral can't be saved yet: the database update for it isn't installed." }, { status: 503 });
    }
    if (error.code === "42501") return NextResponse.json({ error: body.action === "save" && body.isCompany ? "Only a manager or admin can make or change a company template." : "Only the person who made this template can change it." }, { status: 403 });
    console.error(`[templates] ${body.action} failed company=${ctx.companyId}: ${error.message}`);
    return NextResponse.json({ error: "Couldn't save the template." }, { status: 500 });
  }
  return NextResponse.json({ ok: true, id });
}
