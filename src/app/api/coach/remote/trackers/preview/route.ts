import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { scopeColumns, scopeError, TrackerScopeFields } from "@/lib/coach/remote/trackerScope";
import { callLengthMs, stagesAtCalls } from "@/lib/coach/remote/trackerContext";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { rateLimit } from "@/lib/api/rateLimit";
import { readBody } from "@/lib/api/validate";
import { requireSalesCoachManager } from "@/lib/api/requireSalesCoachManager";
import { REMOTE_CONTEXTS } from "@/lib/coach/sessionContext";
import { isSalesCall } from "@/lib/coach/v5/salesOnly";
import { audioBaseIso } from "@/lib/coach/v5/segmentTiming";
import { fetchAllPagedResult } from "@/lib/supabase/paginate";
import { previewTracker, TrackerError, trackerAppliesTo, type PreviewCall, type Segment } from "@/lib/coach/remote/trackers";
import { companyTimeZone } from "@/lib/coach/remote/revenue/daily";
import { IsoDaySchema } from "@/lib/datetime/isoDay";

/**
 * POST /api/coach/remote/trackers/preview { phrases, side, startsOn?, endsOn? } — try a tracker on the 100 most recent phone/video calls before
 * saving it (Gong F11.4). Managers only, like creating one. Reads through the CALLER's client, so only calls this
 * manager may see are checked (coaching_sessions RLS + the reporting tree). Nothing is stored; no AI is used.
 */
const Body = z.object({
  phrases: z.array(z.string().max(80)).min(1).max(200),
  side: z.enum(["rep", "customer", "any"]),
  // 0335/0420: the same window and stage scope as saving (trackerScope.ts), so the preview counts what the tracker will.
  ...TrackerScopeFields,
  // 0344: preview only the calls the tracker would count (its dates), as the real scan does.
  startsOn: IsoDaySchema.nullable().optional(),
  endsOn: IsoDaySchema.nullable().optional(),
  // 0361: preview only the call types the tracker would listen to.
  channels: z.array(z.enum(["phone", "video"])).min(1).max(2).nullable().optional(),
}).superRefine((b, ctx) => { const e = scopeError(b); if (e) ctx.addIssue({ code: "custom", message: e }); });
// Gong previews on 100 calls (ledger F11.4); the keyword matcher needs no AI, so 100 is cheap.
const CALLS = 100;
const SESSION_CHUNK = 25;

export async function POST(req: NextRequest) {
  const limited = rateLimit(req, { id: "remote-tracker-preview", windowMs: 60_000, max: 20 });
  if (limited) return limited;
  const manager = await requireSalesCoachManager(req);
  if (!manager) return NextResponse.json({ error: "Managers only." }, { status: 403 });
  const body = await readBody(req, Body);
  if (body instanceof NextResponse) return body;

  const db = callerScopedDb(req) ?? (await createClient());
  let sq = db
    .from("coaching_sessions")
    .select("id, client_label, started_at, audio_started_at, session_kind, audio_duration_seconds, ended_at")
    .eq("company_id", manager.companyId)
    .in("context", body.channels?.length ? [...new Set(body.channels)] : [...REMOTE_CONTEXTS])
    .neq("status", "active");
  // The dates are the company's calendar days, as the real scan and backfill judge them (audit 2026-12-15: the preview
  // cut UTC days, so a dated tracker previewed on a different set of calls than it then counted). The read is widened a
  // day each side (no zone is more than 14 hours from UTC); trackerAppliesTo then places each call in the company zone.
  const dated = Boolean(body.startsOn || body.endsOn);
  if (body.startsOn) sq = sq.gte("started_at", new Date(Date.parse(`${body.startsOn}T00:00:00Z`) - 86_400_000).toISOString());
  if (body.endsOn) sq = sq.lt("started_at", new Date(Date.parse(`${body.endsOn}T00:00:00Z`) + 2 * 86_400_000).toISOString());
  const timeZone = dated ? ((await companyTimeZone(db, manager.companyId)) ?? "UTC") : "UTC";
  const { data: sessions, error } = await sq.order("started_at", { ascending: false }).limit(dated ? CALLS * 2 : CALLS);
  if (error) {
    console.error(`[tracker-preview] sessions read failed company=${manager.companyId}: ${error.message}`);
    return NextResponse.json({ error: "Couldn't read recent calls." }, { status: 500 });
  }
  // Sales calls only — the one verdict (isSalesCall), as the real scan asks it.
  const rows = ((sessions ?? []) as Array<{ id: string; client_label: string | null; started_at: string; audio_started_at: string | null; session_kind: string | null; audio_duration_seconds: number | null; ended_at: string | null }>).filter(
    (s) => isSalesCall(s.session_kind ?? "sales") && trackerAppliesTo({ starts_on: body.startsOn, ends_on: body.endsOn, timeZone }, s.started_at),
  ).slice(0, CALLS);
  if (rows.length === 0) return NextResponse.json({ preview: { callsChecked: 0, callsWithHits: 0, hitCount: 0, perPhrase: [], examples: [] } });

  // In chunks of calls, each paged in a STABLE order (call, then line): ordering by line alone across many calls let
  // pages overlap or skip lines (review 2026-11-26).
  type Seg = { session_id: string; speaker: string; text: string; seq: number; spoken_at: string | null };
  const segs: Seg[] = [];
  for (let i = 0; i < rows.length; i += SESSION_CHUNK) {
    const ids = rows.slice(i, i + SESSION_CHUNK).map((r) => r.id);
    const { data, error: sErr } = await fetchAllPagedResult<Seg>(
      (from, to) =>
        db
          .from("coaching_transcript_segments_current")
          .select("session_id, speaker, text, seq, spoken_at")
          .in("session_id", ids)
          .order("session_id", { ascending: true })
          .order("seq", { ascending: true })
          .range(from, to),
      { label: "tracker preview transcripts", maxRows: 60_000 },
    );
    if (sErr) {
      console.error(`[tracker-preview] transcripts read failed company=${manager.companyId}: ${sErr.message}`);
      return NextResponse.json({ error: "Couldn't read the transcripts." }, { status: 500 });
    }
    segs.push(...(data ?? []));
  }
  const bySession = new Map<string, Array<{ speaker: string; text: string; seq: number; spoken_at: string | null }>>();
  for (const s of segs) {
    const list = bySession.get(s.session_id) ?? [];
    list.push(s);
    bySession.set(s.session_id, list);
  }
  // 0420: a staged tracker previews only on calls at its stages — the stage each call's deal was at (one batched read,
  // through the caller's client). A failed read is an error, never "every stage".
  const cols = scopeColumns(body);
  let stageMap: Map<string, string | null> | null = null;
  if (cols.stages) {
    const m = await stagesAtCalls(db, manager.companyId, rows.map((r) => ({ id: r.id, startedAt: r.started_at })));
    if (m === "failed") return NextResponse.json({ error: "Couldn't read the deals' stages." }, { status: 500 });
    stageMap = m;
  }
  const calls: PreviewCall[] = rows.map((r) => {
    const base = audioBaseIso(r.started_at, r.audio_started_at);
    const start = base ? Date.parse(base) : NaN;
    const segments: Segment[] = (bySession.get(r.id) ?? []).map((s) => {
      const at = s.spoken_at ? Date.parse(s.spoken_at) : NaN;
      return {
        speaker: s.speaker === "agent" ? "rep" : s.speaker === "customer" ? "customer" : "unknown",
        startMs: Number.isFinite(at) && Number.isFinite(start) && at >= start ? at - start : null,
        text: s.text,
        seq: s.seq,
      };
    });
    return { sessionId: r.id, label: r.client_label, startedAt: r.started_at, segments, callMs: callLengthMs(r, segments.map((g) => g.startMs)), stageAtCall: stageMap ? (stageMap.get(r.id) ?? null) : null };
  });

  try {
    return NextResponse.json({ preview: previewTracker({ name: "preview", phrases: body.phrases, side: body.side, ...cols }, calls) });
  } catch (e) {
    if (e instanceof TrackerError) return NextResponse.json({ error: e.message }, { status: 400 });
    throw e;
  }
}
