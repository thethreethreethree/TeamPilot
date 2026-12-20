import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { recordAudit } from "@/lib/audit/recordAudit";
import { fetchAllPagedInResult } from "@/lib/supabase/paginate";
import { RECORDS_PAGE, dealFieldCells, isRecordKind, parseRecordsAfter, type ExportField, type RecordRow } from "@/lib/coach/remote/companyRecords";
import { replayFields, type AiField, type FieldEvent } from "@/lib/coach/remote/revenue/aiFields";
import { hiddenFrom } from "@/lib/coach/remote/hidePhrases";

/**
 * GET /api/coach/remote/export/records?kind=deals|accounts|contacts|deal_contacts&after=<marker> — one page of the
 * company's deals, accounts, contacts or deal-person links for the company export (C-SEC-26; companyRecords.ts says
 * what each CSV holds). Company admins only, company-pinned, read from the current-state views. A failed read is a 500,
 * so the browser stops rather than writing a CSV that silently misses rows. Each page is audited, counts only.
 */
export const maxDuration = 60;

type Deal = { id: string; rep_id: string | null; name: string | null; organization: string | null; status: string | null; stage_label: string | null; amount: number | string | null; close_date: string | null; next_call_date: string | null; source: string | null; call_count: number | string | null; last_call_at: string | null; account_id: string | null; created_at: string };
type Account = { id: string; name: string | null; created_at: string };
type Contact = { id: string; name: string | null; title: string | null; email: string | null; phone: string | null; account_id: string | null; created_at: string };
type Link = { prospect_id: string; contact_id: string; role: string | null; created_at: string };

type FieldRow = { id: number; prospect_id: string; field_id: string; field_type: FieldEvent["fieldType"]; action: FieldEvent["action"]; value: FieldEvent["value"]; cites: FieldEvent["cites"]; actor_id: string; created_at: string };
const MISSING = new Set(["PGRST205", "42P01", "42883"]);

const fail = (error: string, status = 500) => NextResponse.json({ error }, { status });
const num = (v: number | string | null): number | null => (v === null || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));

export async function GET(req: NextRequest) {
  const limited = rateLimit(req, { id: "remote-company-export-records", windowMs: 60_000, max: 60 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return fail("Not authenticated.", 401);
  if (!ctx.isAdmin) return fail("Only a company admin can export the company's records.", 403);
  const params = new URL(req.url).searchParams;
  const kind = params.get("kind");
  if (!isRecordKind(kind)) return fail("Unknown record kind.", 400);
  const after = parseRecordsAfter(kind, params.get("after"));
  if (after === "bad") return fail("That page marker isn't valid. Start the export again.", 400);

  const admin = createAdminClient();
  const companyId = ctx.companyId;
  let rows: RecordRow[] = [];
  let next: string | null = null;
  let fields: ExportField[] = [];

  if (kind === "deal_contacts") {
    let q = admin.from("deal_contacts_current").select("prospect_id, contact_id, role, created_at").eq("company_id", companyId).neq("role", "removed");
    if (after && "deal" in after) q = q.or(`prospect_id.gt.${after.deal},and(prospect_id.eq.${after.deal},contact_id.gt.${after.contact})`);
    const { data, error } = await q.order("prospect_id").order("contact_id").limit(RECORDS_PAGE);
    if (error) return fail("Couldn't read the people on each deal.");
    const page = (data ?? []) as Link[];
    rows = page.map((l) => ({ dealId: l.prospect_id, contactId: l.contact_id, role: l.role, addedAt: l.created_at }));
    const last = page.at(-1);
    next = page.length === RECORDS_PAGE && last ? `${last.prospect_id}|${last.contact_id}` : null;
  } else {
    const view = kind === "deals" ? "remote_prospects_current" : kind === "accounts" ? "accounts_current" : "contacts_current";
    const cols =
      kind === "deals"
        ? "id, rep_id, name, organization, status, stage_label, amount, close_date, next_call_date, source, call_count, last_call_at, account_id, created_at"
        : kind === "accounts"
          ? "id, name, created_at"
          : "id, name, title, email, phone, account_id, created_at";
    let q = admin.from(view).select(cols).eq("company_id", companyId);
    if (after && "id" in after) q = q.gt("id", after.id);
    const { data, error } = await q.order("id").limit(RECORDS_PAGE);
    if (error) return fail(`Couldn't read the ${kind}.`);
    const page = (data ?? []) as unknown as Array<{ id: string }>;
    const last = page.at(-1);
    next = page.length === RECORDS_PAGE && last ? last.id : null;

    if (kind === "deals") {
      const deals = page as unknown as Deal[];
      const repIds = [...new Set(deals.map((d) => d.rep_id).filter((x): x is string => !!x))];
      const reps = await fetchAllPagedInResult<{ id: string; full_name: string | null }>(repIds, (chunk, from, to) =>
        admin.from("profiles").select("id, full_name").eq("company_id", companyId).in("id", chunk).order("id").range(from, to),
      );
      if (reps.error) return fail("Couldn't read the reps' names.");
      const repName = new Map((reps.data ?? []).map((p) => [p.id, p.full_name]));

      // The company's own AI fields (0470): the list now, each deal's current value replayed from its events
      // (replayFields, §2.2 — the board's reading), an AI answer citing a call hidden from this admin dropped.
      const cells = new Map<string, Record<string, string>>();
      const { data: set, error: setErr } = await admin.from("deal_ai_fields_current").select("fields").eq("company_id", companyId).maybeSingle();
      if (setErr && !MISSING.has(String(setErr.code))) return fail("Couldn't read the company's deal fields.");
      const list = (set?.fields ?? []) as AiField[];
      if (list.length && deals.length) {
        const dealIds = deals.map((d) => d.id);
        const vals = await fetchAllPagedInResult<FieldRow>(dealIds, (chunk, from, to) =>
          admin
            .from("deal_ai_field_values")
            .select("id, prospect_id, field_id, field_type, action, value, cites, actor_id, created_at")
            .eq("company_id", companyId)
            .in("prospect_id", chunk)
            .order("id", { ascending: true })
            .range(from, to),
        );
        if (vals.error) return fail("Couldn't read the deals' field values.");
        const byDeal = new Map<string, FieldEvent[]>();
        for (const r of (vals.data ?? []).slice().sort((a, b) => a.id - b.id)) {
          const k = String(r.prospect_id);
          if (!byDeal.has(k)) byDeal.set(k, []);
          byDeal.get(k)!.push({ fieldId: r.field_id, fieldType: r.field_type, action: r.action, value: r.value, cites: r.cites, actorId: r.actor_id, at: r.created_at });
        }
        const views = new Map([...byDeal].map(([id, evs]) => [id, replayFields(evs, list)]));
        let hidden: Set<string>;
        try {
          hidden = await hiddenFrom(admin, [...views.values()].flatMap((vs) => vs.flatMap((v) => (v.ai?.cites ?? []).map((c) => c.sessionId))), ctx.userId);
        } catch {
          return fail("Couldn't check which calls are hidden, so nothing was exported.");
        }
        for (const [id, vs] of views) cells.set(id, dealFieldCells(vs, hidden));
      }
      fields = list.map((f) => ({ id: f.id, name: f.name }));
      rows = deals.map((d) => ({
        id: d.id,
        name: d.name,
        organization: d.organization,
        rep: d.rep_id ? (repName.get(d.rep_id) ?? null) : null,
        accountId: d.account_id,
        status: d.status ?? "open",
        stage: d.stage_label,
        amount: num(d.amount),
        closeDate: d.close_date,
        nextCallDate: d.next_call_date,
        source: d.source,
        callCount: num(d.call_count) ?? 0,
        lastCallAt: d.last_call_at,
        createdAt: d.created_at,
        fields: cells.get(d.id) ?? {},
      }));
    } else if (kind === "accounts") {
      rows = (page as unknown as Account[]).map((a) => ({ id: a.id, name: a.name, createdAt: a.created_at }));
    } else {
      rows = (page as unknown as Contact[]).map((c) => ({ id: c.id, name: c.name, title: c.title, email: c.email, phone: c.phone, accountId: c.account_id, createdAt: c.created_at }));
    }
  }

  await recordAudit(admin, {
    companyId,
    actorId: ctx.userId,
    action: "session.export",
    objectType: "company_export",
    objectId: new Date().toISOString().slice(0, 10),
    meta: { kind, rows: rows.length, first: after === null },
  });
  return NextResponse.json(kind === "deals" ? { rows, next, fields } : { rows, next });
}
