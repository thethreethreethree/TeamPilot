import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { recordAudit } from "@/lib/audit/recordAudit";
import { fetchAllPagedInResult } from "@/lib/supabase/paginate";
import { RECORDS_PAGE, isRecordKind, parseRecordsAfter, type RecordRow } from "@/lib/coach/remote/companyRecords";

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
  return NextResponse.json({ rows, next });
}
