import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { recordAudit } from "@/lib/audit/recordAudit";
import { fetchAllPagedInResult } from "@/lib/supabase/paginate";
import { hiddenFrom } from "@/lib/coach/remote/hidePhrases";
import { activeTrims, type TrimRow } from "@/lib/coach/remote/trim";
import { assetUrlToStoragePath, signAssetUrls } from "@/lib/storage/assets";
import { EXPORT_PAGE, LINK_HOURS, exportCursorOf, parseExportCursor, transcriptFileText, type ExportedCall, type ExportLine } from "@/lib/coach/remote/companyExport";

/**
 * GET /api/coach/remote/export/calls?cursor=<startedAt|id> — one page of the company's phone and video calls for the
 * company export (C-SEC-26; companyExport.ts says what the ZIP holds). Company admins only.
 *
 * Each call comes with its transcript file text (the current-transcript view, trimmed lines already out) and a
 * recording link that works for LINK_HOURS. A recording with an active trim gets no link: the file still holds the
 * trimmed section, the rule the single-call download keeps. Calls hidden from this admin are skipped — read as the
 * admin, the export never holds a call they could not open. Any failed read stops the page with a 500, so the browser
 * stops too: an export that silently missed calls would be read as complete. Each page is written to the audit log
 * (counts only).
 */
export const maxDuration = 60;

type Session = { id: string; agent_id: string | null; context: string; started_at: string; ended_at: string | null; outcome: string | null; client_label: string | null; audio_asset_url: string | null; audio_started_at: string | null };
type Seg = { id: number; session_id: string; seq: number; speaker: string; text: string; spoken_at: string | null };

const fail = (error: string, status = 500) => NextResponse.json({ error }, { status });

export async function GET(req: NextRequest) {
  const limited = rateLimit(req, { id: "remote-company-export", windowMs: 60_000, max: 60 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return fail("Not authenticated.", 401);
  if (!ctx.isAdmin) return fail("Only a company admin can export the company's calls.", 403);
  const cursor = parseExportCursor(new URL(req.url).searchParams.get("cursor"));
  if (cursor === "bad") return fail("That page marker isn't valid. Start the export again.", 400);

  const admin = createAdminClient();
  const companyId = ctx.companyId;
  // Newest first, id breaking ties; the next page starts strictly after the last call of this one. Hidden calls are
  // read and dropped, so a page may hold fewer than EXPORT_PAGE calls while more remain (`next` says so).
  let q = admin
    .from("coaching_sessions")
    .select("id, agent_id, context, started_at, ended_at, outcome, client_label, audio_asset_url, audio_started_at")
    .eq("company_id", companyId)
    .in("context", ["phone", "video"]);
  if (cursor) q = q.or(`started_at.lt."${cursor.startedAt}",and(started_at.eq."${cursor.startedAt}",id.lt.${cursor.id})`);
  const { data: rows, error: sErr } = await q.order("started_at", { ascending: false }).order("id", { ascending: false }).limit(EXPORT_PAGE);
  if (sErr) return fail("Couldn't read the calls.");
  const page = (rows ?? []) as Session[];
  const last = page.at(-1);
  const next = page.length === EXPORT_PAGE && last ? exportCursorOf({ startedAt: last.started_at, id: last.id }) : null;
  // Hidden from this admin: judged for this page's calls only (hiddenFrom asks the same SQL authority as the company-wide
  // list, rss_call_hidden_for), not the company's whole hide list again on every page (review 2026-12-20).
  let hidden: Set<string>;
  try {
    hidden = await hiddenFrom(admin, page.map((s) => String(s.id)), ctx.userId);
  } catch {
    return fail("Couldn't check which calls are hidden, so nothing was exported.");
  }
  const sessions = page.filter((s) => !hidden.has(String(s.id)));
  const ids = sessions.map((s) => String(s.id));
  if (ids.length === 0) return NextResponse.json({ calls: [], next, skippedHidden: page.length });

  const repIds = [...new Set(sessions.map((s) => s.agent_id).filter((x): x is string => !!x))];
  const [segs, links, names, trims, scores] = await Promise.all([
    fetchAllPagedInResult<Seg>(
      ids,
      (k, f, t) =>
        admin.from("coaching_transcript_segments_current").select("id, session_id, seq, speaker, text, spoken_at").in("session_id", k).order("session_id").order("seq").order("id").range(f, t),
      { label: "company export transcripts", maxRows: 200_000 },
    ),
    fetchAllPagedInResult<{ id: number; session_id: string; prospect_id: string }>(
      ids,
      (k, f, t) => admin.from("remote_prospect_calls").select("id, session_id, prospect_id").eq("company_id", companyId).in("session_id", k).order("id").range(f, t),
      { label: "company export deals" },
    ),
    fetchAllPagedInResult<{ id: string; full_name: string | null }>(
      repIds,
      (k, f, t) => admin.from("profiles").select("id, full_name").eq("company_id", companyId).in("id", k).order("id").range(f, t),
      { label: "company export names" },
    ),
    fetchAllPagedInResult<TrimRow & { session_id: string }>(
      ids,
      (k, f, t) => admin.from("recording_trims").select("id, session_id, start_ms, end_ms, created_at, trimmed_by").eq("company_id", companyId).in("session_id", k).order("id").range(f, t),
      { label: "company export trims" },
    ),
    // The latest Pitch Score per call (a call can be re-scored; newest first, id last for a stable order). Never the
    // score row's own transcript column.
    fetchAllPagedInResult<{ id: string; session_id: string; total: number | string; band: string | null; qualifying: boolean; created_at: string }>(
      ids,
      (k, f, t) =>
        admin.from("pitch_scores").select("id, session_id, total, band, qualifying, created_at").eq("company_id", companyId).in("session_id", k).order("session_id").order("created_at", { ascending: false }).order("id").range(f, t),
      { label: "company export scores" },
    ),
  ]);
  if (segs.error || links.error || names.error || trims.error || scores.error) return fail("Couldn't read every call on this page, so the export stopped. Try again.");

  const trimRows = trims.data ?? [];
  let restoredIds: string[] = [];
  if (trimRows.length) {
    const restored = await fetchAllPagedInResult<{ id: number; trim_id: string }>(
      trimRows.map((t) => String(t.id)),
      (k, f, t) => admin.from("recording_trim_restores").select("id, trim_id").eq("company_id", companyId).in("trim_id", k).order("id").range(f, t),
      { label: "company export trim restores" },
    );
    if (restored.error) return fail("Couldn't check the calls' trims, so the export stopped. Try again.");
    restoredIds = (restored.data ?? []).map((r) => String(r.trim_id));
  }
  const trimmed = new Set<string>();
  const bySession = new Map<string, TrimRow[]>();
  for (const t of trimRows) bySession.set(String(t.session_id), [...(bySession.get(String(t.session_id)) ?? []), t]);
  for (const [sid, list] of bySession) if (activeTrims(list, restoredIds).length > 0) trimmed.add(sid);

  const paths = new Map<string, string>();
  for (const s of sessions) {
    const p = assetUrlToStoragePath(s.audio_asset_url);
    if (p && !trimmed.has(String(s.id))) paths.set(String(s.id), p);
  }
  const signed = await signAssetUrls([...paths.values()], LINK_HOURS * 3600);

  const linesOf = new Map<string, ExportLine[]>();
  for (const g of segs.data ?? []) {
    const sid = String(g.session_id);
    const list = linesOf.get(sid) ?? [];
    list.push({ speaker: g.speaker, text: g.text, spokenAt: g.spoken_at });
    linesOf.set(sid, list);
  }
  const dealOf = new Map((links.data ?? []).map((l) => [String(l.session_id), String(l.prospect_id)]));
  const nameOf = new Map((names.data ?? []).map((n) => [String(n.id), n.full_name]));
  const scoreOf = new Map<string, { total: number; band: string | null; counted: boolean }>();
  for (const r of [...(scores.data ?? [])].sort((a, b) => (a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : 0))) {
    const sid = String(r.session_id);
    if (!scoreOf.has(sid) && Number.isFinite(Number(r.total))) scoreOf.set(sid, { total: Number(r.total), band: r.band, counted: r.qualifying });
  }

  const calls: ExportedCall[] = sessions.map((s) => {
    const id = String(s.id);
    const lines = linesOf.get(id) ?? [];
    const path = paths.get(id);
    const url = path ? signed.get(path) : null;
    return {
      id,
      startedAt: s.started_at,
      endedAt: s.ended_at,
      channel: s.context,
      rep: s.agent_id ? (nameOf.get(s.agent_id) ?? null) : null,
      clientLabel: s.client_label,
      outcome: s.outcome,
      dealId: dealOf.get(id) ?? null,
      transcript: lines.length ? transcriptFileText({ clientLabel: s.client_label, startedAt: s.started_at, audioStartedAt: s.audio_started_at, lines }) : null,
      score: scoreOf.get(id) ?? null,
      recording: trimmed.has(id) && s.audio_asset_url ? { none: "trimmed" } : !path ? { none: "no recording" } : url ? { url } : { none: "link failed" },
    };
  });

  await recordAudit(admin, {
    companyId,
    actorId: ctx.userId,
    action: "session.export",
    objectType: "company_export",
    objectId: new Date().toISOString().slice(0, 10),
    meta: { calls: calls.length, transcripts: calls.filter((c) => c.transcript !== null).length, links: calls.filter((c) => "url" in c.recording).length, first: cursor === null },
  });
  return NextResponse.json({ calls, next, skippedHidden: page.length - sessions.length });
}
