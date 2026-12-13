import { NextRequest, NextResponse } from "next/server";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { getSession } from "@/lib/data/salesCoach";
import { currentObjections, OBJECTION_LABEL, type ObjectionRow, type ObjectionType, type ReadRow } from "@/lib/coach/remote/objections";
import { audioBaseIso } from "@/lib/coach/v5/segmentTiming";

/**
 * GET /api/coach/remote/:id/objections — the objections on ONE call (gap C-CI-100; Gong "objection markers on the call"):
 *   { state: "not_read" | "unusable" | "read", items: [{ type, label, handled, atMs }] } in the order they were said.
 * The same rows the objection tracker counts (currentObjections: the newest read, only when usable). Everything is read
 * through the caller's client — the call opens only for someone who may see it (RLS; a hidden call → 404), and the
 * objection rows and lines follow the call's own access. No customer words: a type, whether it was handled, and when.
 * atMs is the line's time from the recording's start (as the tracker's links), null when the line has no time.
 */
const MISSING = new Set(["PGRST205", "42P01"]);

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const limited = rateLimit(req, { id: "remote-call-objections", windowMs: 60_000, max: 120 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const { id } = await params;
  const db = callerScopedDb(req) ?? (await createClient());
  if (!(await getSession(id, db))) return NextResponse.json({ error: "Session not found or not accessible." }, { status: 404 });
  const fail = (what: string, msg: string) => {
    console.error(`[call-objections] ${what} read failed session=${id}: ${msg}`);
    return NextResponse.json({ error: "Couldn't load this call's objections." }, { status: 500 });
  };

  const [r, o, c] = await Promise.all([
    db.from("call_objection_reads").select("session_id, transcript_version, status").eq("session_id", id),
    db.from("call_objections").select("session_id, rep_id, transcript_version, category, seq, handled").eq("session_id", id).order("seq").limit(500),
    db.from("coaching_sessions").select("started_at, audio_started_at").eq("id", id).maybeSingle(),
  ]);
  if (r.error) return MISSING.has(String((r.error as { code?: string }).code)) ? NextResponse.json({ state: "not_read", items: [] }) : fail("reads", r.error.message);
  if (o.error) return fail("objections", o.error.message);
  if (c.error) return fail("call", c.error.message);
  const { newest, rows } = currentObjections((r.data ?? []) as ReadRow[], (o.data ?? []) as ObjectionRow[]);
  const read = newest.get(id);
  if (!read) return NextResponse.json({ state: "not_read", items: [] });
  if (read.status !== "read") return NextResponse.json({ state: "unusable", items: [] });

  const timeOf = new Map<number, number>();
  const base = c.data ? audioBaseIso(String(c.data.started_at), (c.data.audio_started_at as string | null) ?? null) : null;
  const seqs = [...new Set(rows.map((x) => x.seq))];
  if (seqs.length && base) {
    const { data: segs, error } = await db.from("coaching_transcript_segments_current").select("seq, spoken_at").eq("session_id", id).in("seq", seqs);
    if (error) return fail("lines", error.message);
    for (const g of (segs ?? []) as Array<{ seq: number; spoken_at: string | null }>) {
      const ms = g.spoken_at ? Date.parse(g.spoken_at) - Date.parse(base) : NaN;
      if (Number.isFinite(ms) && ms >= 0) timeOf.set(Number(g.seq), ms);
    }
  }
  const items = rows
    .sort((a, b) => a.seq - b.seq)
    .map((x) => ({ type: x.category, label: OBJECTION_LABEL[x.category as ObjectionType], handled: x.handled, atMs: timeOf.get(x.seq) ?? null }));
  return NextResponse.json({ state: "read", items });
}
