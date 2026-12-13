import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { fetchAllPagedResult } from "@/lib/supabase/paginate";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { requireSalesCoachManager } from "@/lib/api/requireSalesCoachManager";
import { treeFilterReps } from "@/lib/api/treeAccess";
import { hiddenFrom } from "@/lib/coach/remote/hidePhrases";
import { canPlay, shareBySession } from "@/lib/coach/remote/library";
import { activeTrims, type TrimRow } from "@/lib/coach/remote/trim";

/**
 * GET /api/coach/remote/library/[itemId]/transcript — the words of ONE library item, for whoever may play it
 * (founder revision 2026-12-13: "how does John answer 'I'm not interested'… jumping to the clip with its transcript").
 *
 * The SAME rule as playing it, consumed rather than re-derived (§2.2): canPlay — the rep, a manager whose tree holds
 * the rep, or a peer on an item in a company folder whose rep approved sharing (shareBySession). Otherwise 404, so an
 * item's existence is not confirmed. A removed item, or a call hidden from this viewer (rss_call_hidden_for via
 * hiddenFrom: a company phrase or the rep made it private), is 404 too.
 *
 * A clip returns only the lines spoken inside it (a line's time is spoken_at minus the call's start, as the call page
 * seeks); lines with no time cannot be placed in a clip and are counted, not guessed. Lines inside a manager's cut
 * (recording_trims still in force) are left out — the cut is there so nobody hears that stretch, and reading it is
 * hearing it. Service role, every statement pinned to the caller's company; no customer label is returned.
 */
const ID = /^[0-9a-f-]{8,64}$/i;
type Line = { speaker: string; text: string; seq: number; spoken_at: string | null };

export async function GET(req: NextRequest, { params }: { params: Promise<{ itemId: string }> }) {
  const limited = rateLimit(req, { id: "library-transcript", windowMs: 60_000, max: 60 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const { itemId } = await params;
  const notFound = () => NextResponse.json({ error: "Not in the library for you." }, { status: 404 });
  if (!ID.test(itemId)) return notFound();
  const admin = createAdminClient();
  const fail = (what: string, msg: string) => {
    console.error(`[library-transcript] ${what} failed company=${ctx.companyId} item=${itemId}: ${msg}`);
    return NextResponse.json({ error: "Couldn't load the transcript." }, { status: 500 });
  };

  const { data: item, error: iErr } = await admin.from("library_items").select("id, folder_id, session_id, snippet_id, rep_id").eq("company_id", ctx.companyId).eq("id", itemId).maybeSingle();
  if (iErr) return fail("item", iErr.message);
  if (!item) return notFound();
  const sessionId = String(item.session_id);
  const repId = String(item.rep_id);

  const [removed, folder] = await Promise.all([
    admin.from("library_item_removals").select("id").eq("company_id", ctx.companyId).eq("item_id", itemId).limit(1),
    admin.from("library_folders_current").select("id, is_company").eq("company_id", ctx.companyId).eq("id", item.folder_id).maybeSingle(),
  ]);
  if (removed.error) return fail("removals", removed.error.message);
  if (folder.error) return fail("folder", folder.error.message);
  if ((removed.data ?? []).length > 0 || !folder.data) return notFound();

  let playable: boolean;
  try {
    const viewerIsRep = repId === ctx.userId;
    const viewerCanViewRep = !viewerIsRep && (await requireSalesCoachManager(req)) !== null && (await treeFilterReps(req, [repId])).length === 1;
    const shareable = (await shareBySession(admin, ctx.companyId, [sessionId])).get(sessionId)?.share.shareable ?? false;
    playable = canPlay({ viewerIsRep, viewerCanViewRep, inCompanyFolder: folder.data.is_company === true, shareable });
    if (playable && (await hiddenFrom(admin, [sessionId], ctx.userId)).has(sessionId)) playable = false;
  } catch (e) {
    return fail("access", e instanceof Error ? e.message : String(e));
  }
  if (!playable) return notFound();

  const [sess, snip, trims] = await Promise.all([
    admin.from("coaching_sessions").select("id, started_at").eq("company_id", ctx.companyId).eq("id", sessionId).maybeSingle(),
    item.snippet_id
      ? admin.from("snippets").select("id, start_ms, end_ms, title").eq("company_id", ctx.companyId).eq("id", item.snippet_id).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    admin.from("recording_trims").select("id, start_ms, end_ms, created_at, trimmed_by").eq("company_id", ctx.companyId).eq("session_id", sessionId),
  ]);
  if (sess.error || !sess.data) return fail("session", sess.error?.message ?? "no session");
  if (snip.error) return fail("snippet", snip.error.message);
  if (trims.error) return fail("trims", trims.error.message);
  const trimIds = ((trims.data ?? []) as TrimRow[]).map((t) => String(t.id));
  const restores = trimIds.length
    ? await admin.from("recording_trim_restores").select("trim_id").eq("company_id", ctx.companyId).in("trim_id", trimIds)
    : { data: [], error: null };
  if (restores.error) return fail("restores", restores.error.message);
  const cuts = activeTrims((trims.data ?? []) as TrimRow[], ((restores.data ?? []) as Array<{ trim_id: string }>).map((r) => String(r.trim_id)));

  const segs = await fetchAllPagedResult<Line>(
    (f, t) => admin.from("coaching_transcript_segments_current").select("speaker, text, seq, spoken_at").eq("session_id", sessionId).order("seq", { ascending: true }).range(f, t),
    { label: "library transcript lines" },
  );
  if (segs.error) return fail("lines", segs.error.message);

  const base = Date.parse(String(sess.data.started_at));
  const clip = snip.data ? { startMs: Number(snip.data.start_ms), endMs: Number(snip.data.end_ms), title: String(snip.data.title ?? "") } : null;
  const lines: Array<{ speaker: string; text: string; atMs: number | null }> = [];
  let untimed = 0;
  let cutOut = 0;
  for (const s of segs.data ?? []) {
    const t = s.spoken_at ? Date.parse(s.spoken_at) : NaN;
    const atMs = Number.isFinite(t) && Number.isFinite(base) && t >= base ? t - base : null;
    if (atMs !== null && cuts.some((c) => atMs >= c.start_ms && atMs < c.end_ms)) { cutOut += 1; continue; }
    if (clip) {
      if (atMs === null) { untimed += 1; continue; }
      if (atMs < clip.startMs || atMs > clip.endMs) continue;
    } else if (atMs === null && cuts.length > 0) {
      // A cut is in force and this line cannot be placed outside it: left out rather than risk reading the cut.
      untimed += 1;
      continue;
    }
    lines.push({ speaker: s.speaker === "agent" ? "rep" : s.speaker === "customer" ? "customer" : "unknown", text: s.text, atMs });
  }
  return NextResponse.json({ clip, lines, untimed, cutOut });
}
