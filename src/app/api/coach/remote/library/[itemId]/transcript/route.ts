import { NextRequest, NextResponse } from "next/server";
import { audioBaseIso } from "@/lib/coach/v5/segmentTiming";
import { isUuid } from "@/lib/api/isUuid";
import { createAdminClient } from "@/lib/supabase/admin";
import { fetchAllPagedResult } from "@/lib/supabase/paginate";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { libraryItemAccess } from "@/lib/coach/remote/libraryItemAccess";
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
type Line = { speaker: string; text: string; seq: number; spoken_at: string | null };

export async function GET(req: NextRequest, { params }: { params: Promise<{ itemId: string }> }) {
  const limited = rateLimit(req, { id: "library-transcript", windowMs: 60_000, max: 60 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const { itemId } = await params;
  if (!isUuid(itemId)) return NextResponse.json({ error: "Not found." }, { status: 404 });
  const notFound = () => NextResponse.json({ error: "Not in the library for you." }, { status: 404 });
  const admin = createAdminClient();
  const fail = (what: string, msg: string) => {
    console.error(`[library-transcript] ${what} failed company=${ctx.companyId} item=${itemId}: ${msg}`);
    return NextResponse.json({ error: "Couldn't load the transcript." }, { status: 500 });
  };

  let item;
  try {
    const access = await libraryItemAccess(req, admin, ctx, itemId);
    if (!access.ok) return notFound();
    item = access.item;
  } catch (e) {
    return fail("access", e instanceof Error ? e.message : String(e));
  }
  const sessionId = item.session_id;

  const [sess, snip, trims] = await Promise.all([
    admin.from("coaching_sessions").select("id, started_at, audio_started_at").eq("company_id", ctx.companyId).eq("id", sessionId).maybeSingle(),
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

  // The recording's own start (audioBaseIso, the one rule the player, trackers and trim filter use): a live or dialed
  // call's recorder starts seconds after started_at, and measuring from started_at put every line late (review 2026-12-20).
  const baseIso = audioBaseIso((sess.data.started_at as string | null) ?? null, (sess.data.audio_started_at as string | null) ?? null);
  const base = baseIso ? Date.parse(baseIso) : NaN;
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
