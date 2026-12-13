import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { readBody } from "@/lib/api/validate";
import { requireSalesCoachManager } from "@/lib/api/requireSalesCoachManager";
import { fetchAllPagedResult } from "@/lib/supabase/paginate";
import { accuracy, latestVerdicts } from "@/lib/coach/remote/trackerReview";

/**
 * /api/coach/remote/trackers/:id/review — Gong gap C-CI-53 (0483): review a tracker's hits.
 *   GET  → { accuracy, hits: [{ id, sessionId, atMs, speaker, matched, at, verdict }] } — the newest REVIEW_SHOWN hits on
 *        calls' current transcripts that this person may read (tracker_hits' RLS: tree and hidden calls), with their
 *        verdicts, and the tracker's accuracy over every reviewed hit. Managers only: reviews are read under 0483's
 *        manager policy, so a rep gets a 403, never an empty "nothing reviewed".
 *   POST { hitId, verdict } → { ok } — appended as the caller; 0483's insert policy is the gate (manager, a hit they may
 *        read, on this tracker), mapped to a 403 — the route does not re-derive it (§2.2).
 * Any failed read is a 500.
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const REVIEW_SHOWN = 20;
const SCAN = 200;
const Body = z.object({ hitId: z.number().int().positive(), verdict: z.enum(["right", "wrong"]) });

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const limited = rateLimit(req, { id: "tracker-review-read", windowMs: 60_000, max: 60 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const { id } = await params;
  if (!UUID.test(id)) return NextResponse.json({ error: "Tracker not found." }, { status: 404 });
  const db = callerScopedDb(req) ?? (await createClient());
  const fail = (what: string, msg: string) => {
    console.error(`[tracker-review] ${what} failed tracker=${id}: ${msg}`);
    return NextResponse.json({ error: "Couldn't load this tracker's hits." }, { status: 500 });
  };
  // Managers only (requireSalesCoachManager, the one authority for the rule); 0483's policies gate the rows themselves.
  if (!(await requireSalesCoachManager(req))) return NextResponse.json({ error: "Only a manager can review a tracker's hits." }, { status: 403 });

  const { data: reviews, error: rErr } = await fetchAllPagedResult<{ id: number; hit_id: number; verdict: string }>(
    (f, t) => db.from("tracker_hit_reviews").select("id, hit_id, verdict").eq("tracker_id", id).order("id").range(f, t),
    { label: "tracker reviews", maxRows: 50_000 },
  );
  if (rErr) return fail("reviews", rErr.message);
  const verdicts = latestVerdicts(reviews ?? []);

  const { data: hits, error: hErr } = await db.from("tracker_hits").select("id, session_id, at_ms, speaker, matched, transcript_version, created_at").eq("tracker_id", id).order("id", { ascending: false }).limit(SCAN);
  if (hErr) return fail("hits", hErr.message);
  const rows = (hits ?? []) as Array<{ id: number; session_id: string; at_ms: number | null; speaker: string; matched: string; transcript_version: number; created_at: string }>;
  const sessions = [...new Set(rows.map((h) => String(h.session_id)))];
  const versionOf = new Map<string, number>();
  if (sessions.length) {
    const { data: stats, error: sErr } = await db.from("session_interaction_stats").select("session_id, transcript_version").in("session_id", sessions);
    if (sErr) return fail("versions", sErr.message);
    for (const s of (stats ?? []) as Array<{ session_id: string; transcript_version: number }>) versionOf.set(String(s.session_id), Math.max(versionOf.get(String(s.session_id)) ?? 0, Number(s.transcript_version)));
  }
  // Only hits on a call's current transcript: a mis-hearing a re-transcription fixed isn't the tracker's to answer for.
  const current = rows.filter((h) => versionOf.get(String(h.session_id)) === Number(h.transcript_version)).slice(0, REVIEW_SHOWN);
  return NextResponse.json({
    accuracy: accuracy(verdicts),
    hits: current.map((h) => ({ id: Number(h.id), sessionId: String(h.session_id), atMs: h.at_ms, speaker: h.speaker, matched: h.matched, at: h.created_at, verdict: verdicts.get(String(h.id)) ?? null })),
  });
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const limited = rateLimit(req, { id: "tracker-review-write", windowMs: 60_000, max: 120 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const { id } = await params;
  if (!UUID.test(id)) return NextResponse.json({ error: "Tracker not found." }, { status: 404 });
  const body = await readBody(req, Body);
  if (body instanceof NextResponse) return body;
  const db = callerScopedDb(req) ?? (await createClient());
  const { error } = await db.from("tracker_hit_reviews").insert({ company_id: ctx.companyId, tracker_id: id, hit_id: body.hitId, verdict: body.verdict, reviewer_id: ctx.userId });
  if (error) {
    if (error.code === "42501") return NextResponse.json({ error: "Only a manager can review this hit." }, { status: 403 });
    console.error(`[tracker-review] save failed tracker=${id}: ${error.message}`);
    return NextResponse.json({ error: "Couldn't save that review." }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
