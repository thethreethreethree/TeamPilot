import { NextRequest, NextResponse } from "next/server";
import { isUuid } from "@/lib/api/isUuid";
import { createAdminClient } from "@/lib/supabase/admin";
import { fetchAllPagedIn, fetchAllPagedResult } from "@/lib/supabase/paginate";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { recordAudit } from "@/lib/audit/recordAudit";
import { libraryItemAccess } from "@/lib/coach/remote/libraryItemAccess";
import { readJsonObject } from "@/lib/api/readJsonObject";
import { isMissingColumnError } from "@/lib/coach/v5/migrationGuard";

/**
 * GET / POST /api/coach/remote/library/[itemId]/comments — teammates comment on a call in the Library (gap C-ENAB-41,
 * "review and comment on each others' calls"; founder revision 2026-12-13: "learn from other reps").
 *
 * Who may read and add comments is exactly who may play the item — the verdict libraryItemAccess returns, consumed,
 * never re-derived (§2.2): the rep, a manager whose tree holds the rep, or a teammate on a company-library item the rep
 * approved for sharing. Anyone else gets 404, so an item's existence is never confirmed. A failed access read is 500,
 * never a silent empty list.
 *
 * A comment is said once (0500: append-only; only erasure deletes it, with the call — §3.1.1). Written with the service
 * role as the caller, every statement pinned to the caller's company. The audit records that a comment was made and its
 * length, never its words.
 *
 * A comment may point at a moment of the call (0548 at_ms, C-ENAB-41 time-stamped comments): milliseconds on the call's
 * clock, the clock a clip's start and end use. A clip's comment must fall inside the clip. Before 0548 is applied the
 * list reads without moments, and a comment with a moment is refused with a sentence (a plain one still posts).
 */
const MAX_COMMENT = 1000;
const MAX_AT_MS = 6 * 3600 * 1000; // 0548's bound
type Row = { id: string; author_id: string; body: string; created_at: string; at_ms?: number | null };

async function gate(req: NextRequest, itemId: string, label: string) {
  const ctx = await resolveApiAuth(req);
  if (!ctx) return { ok: false, res: NextResponse.json({ error: "Not authenticated." }, { status: 401 }) } as const;
  const admin = createAdminClient();
  try {
    const access = await libraryItemAccess(req, admin, ctx, itemId);
    if (!access.ok) return { ok: false, res: NextResponse.json({ error: "Not in the library for you." }, { status: 404 }) } as const;
    return { ok: true, ctx, admin, item: access.item } as const;
  } catch (e) {
    console.error(`[library-comments] ${label} access failed company=${ctx.companyId} item=${itemId}: ${e instanceof Error ? e.message : String(e)}`);
    return { ok: false, res: NextResponse.json({ error: "Couldn't load the comments." }, { status: 500 }) } as const;
  }
}


/** Comments one library item can hold (review 2026-12-20). */
const MAX_COMMENTS = 1000;
export async function GET(req: NextRequest, { params }: { params: Promise<{ itemId: string }> }): Promise<NextResponse> {
  const limited = rateLimit(req, { id: "library-comments", windowMs: 60_000, max: 60 });
  if (limited) return limited;
  const { itemId } = await params;
  if (!isUuid(itemId)) return NextResponse.json({ error: "Not found." }, { status: 404 });
  const g = await gate(req, itemId, "read");
  if (!g.ok) return g.res;
  const { ctx, admin } = g;

  let rows = await fetchAllPagedResult<Row>(
    (f, t) => admin.from("library_item_comments").select("id, author_id, body, created_at, at_ms").eq("company_id", ctx.companyId).eq("item_id", itemId).order("created_at", { ascending: true }).order("id", { ascending: true }).range(f, t),
    { label: "library comments" },
  );
  if (rows.error) {
    // The paged reader keeps only the message, so the column is asked about directly: before 0548 the list reads
    // without moments; any other failure stays a failure.
    const probe = await admin.from("library_item_comments").select("at_ms").eq("company_id", ctx.companyId).limit(1);
    if (isMissingColumnError(probe.error, "at_ms"))
      rows = await fetchAllPagedResult<Row>(
        (f, t) => admin.from("library_item_comments").select("id, author_id, body, created_at").eq("company_id", ctx.companyId).eq("item_id", itemId).order("created_at", { ascending: true }).order("id", { ascending: true }).range(f, t),
        { label: "library comments" },
      );
  }
  if (rows.error || !rows.data) {
    console.error(`[library-comments] read failed company=${ctx.companyId} item=${itemId}: ${rows.error?.message ?? "no rows"}`);
    return NextResponse.json({ error: "Couldn't load the comments." }, { status: 500 });
  }
  const list = rows.data;
  const authorIds = [...new Set(list.map((r) => String(r.author_id)))];
  const names = new Map<string, string>();
  try {
    const people = await fetchAllPagedIn<{ id: string; full_name: string | null }>(
      authorIds,
      (chunk, f, t) => admin.from("profiles").select("id, full_name").eq("company_id", ctx.companyId).in("id", chunk).order("id", { ascending: true }).range(f, t),
      { label: "library comment authors" },
    );
    for (const p of people) names.set(String(p.id), String(p.full_name ?? "").trim());
  } catch (e) {
    console.error(`[library-comments] authors failed company=${ctx.companyId} item=${itemId}: ${e instanceof Error ? e.message : String(e)}`);
    return NextResponse.json({ error: "Couldn't load the comments." }, { status: 500 });
  }
  return NextResponse.json({
    comments: list.map((r) => ({
      id: String(r.id),
      body: String(r.body),
      createdAt: String(r.created_at),
      atMs: typeof r.at_ms === "number" ? r.at_ms : null,
      author: names.get(String(r.author_id)) || "A teammate",
      mine: String(r.author_id) === ctx.userId,
    })),
  });
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ itemId: string }> }): Promise<NextResponse> {
  const limited = rateLimit(req, { id: "library-comment-add", windowMs: 60_000, max: 20 });
  if (limited) return limited;
  const { itemId } = await params;
  if (!isUuid(itemId)) return NextResponse.json({ error: "Not found." }, { status: 404 });
  let body: unknown;
  try { body = await readJsonObject(req); } catch { body = null; }
  const text = typeof (body as { body?: unknown } | null)?.body === "string" ? ((body as { body: string }).body).trim() : "";
  if (text.length < 1 || text.length > MAX_COMMENT) return NextResponse.json({ error: `A comment is 1 to ${MAX_COMMENT} characters.` }, { status: 400 });
  const rawAt = (body as { atMs?: unknown } | null)?.atMs;
  if (rawAt !== undefined && rawAt !== null && !(Number.isInteger(rawAt) && (rawAt as number) >= 0 && (rawAt as number) <= MAX_AT_MS))
    return NextResponse.json({ error: "The moment must be a time in the call." }, { status: 400 });
  const atMs = typeof rawAt === "number" ? rawAt : null;

  const g = await gate(req, itemId, "add");
  if (!g.ok) return g.res;
  const { ctx, admin, item } = g;
  if (atMs !== null && item.snippet_id) {
    // A clip's comment points inside the clip: the moment a teammate heard, never a part of the call they can't play.
    const { data: clip, error: clipErr } = await admin.from("snippets").select("start_ms, end_ms").eq("company_id", ctx.companyId).eq("id", item.snippet_id).maybeSingle();
    if (clipErr) {
      console.error(`[library-comments] clip read failed company=${ctx.companyId} item=${itemId}: ${clipErr.message}`);
      return NextResponse.json({ error: "Couldn't save the comment." }, { status: 500 });
    }
    const c = clip as { start_ms: number; end_ms: number } | null;
    if (!c || atMs < Number(c.start_ms) || atMs > Number(c.end_ms)) return NextResponse.json({ error: "That moment isn't in this clip." }, { status: 400 });
  }
  // A ceiling on one item's comments (review 2026-12-20); the list reads them all, so it stays readable.
  const { count, error: nErr } = await admin.from("library_item_comments").select("id", { count: "exact", head: true }).eq("company_id", ctx.companyId).eq("item_id", itemId);
  if (nErr) {
    console.error(`[library-comments] count failed company=${ctx.companyId} item=${itemId}: ${nErr.message}`);
    return NextResponse.json({ error: "Couldn't save the comment." }, { status: 500 });
  }
  if ((count ?? 0) >= MAX_COMMENTS) return NextResponse.json({ error: `This item has ${MAX_COMMENTS} comments, the most it can hold.` }, { status: 409 });
  const { data, error } = await admin
    .from("library_item_comments")
    .insert({ company_id: ctx.companyId, item_id: itemId, author_id: ctx.userId, body: text, ...(atMs !== null ? { at_ms: atMs } : {}) })
    .select("id, created_at")
    .single();
  if (error && atMs !== null && isMissingColumnError(error, "at_ms"))
    return NextResponse.json({ error: "Comments at a moment aren't switched on yet. Post it without the time." }, { status: 503 });
  if (error || !data) {
    console.error(`[library-comments] insert failed company=${ctx.companyId} item=${itemId}: ${error?.message ?? "no row"}`);
    return NextResponse.json({ error: "Couldn't save the comment." }, { status: 500 });
  }
  await recordAudit(admin, { companyId: ctx.companyId, actorId: ctx.userId, action: "library.comment", objectType: "library_item", objectId: itemId, meta: { length: text.length, atMoment: atMs !== null } });
  return NextResponse.json({ comment: { id: String(data.id), body: text, createdAt: String(data.created_at), atMs, author: "You", mine: true } }, { status: 201 });
}
