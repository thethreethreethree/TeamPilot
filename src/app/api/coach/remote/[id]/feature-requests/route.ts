import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { readBody } from "@/lib/api/validate";
import { TITLE_MAX } from "@/lib/coach/remote/featureRequests";

/**
 * POST /api/coach/remote/:id/feature-requests { seq, atMs?, title } — flag a line of this call as a feature request
 * (0488; gap C-CI-81), through the CALLER's client: the table's insert policy (they can open the call, as themselves,
 * in their company) is the gate, and a refusal is a 404 — the call is not one they can open. Append-only.
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const Body = z.object({ seq: z.number().int().min(0), atMs: z.number().int().min(0).nullable().optional(), title: z.string().trim().min(1).max(TITLE_MAX).refine((t) => t.toLowerCase() !== "[erased]", "Write what they asked for.") });

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const limited = rateLimit(req, { id: "remote-feature-request", windowMs: 60_000, max: 30 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const { id } = await params;
  if (!UUID.test(id)) return NextResponse.json({ error: "Call not found." }, { status: 404 });
  const body = await readBody(req, Body);
  if (body instanceof NextResponse) return body;
  const db = callerScopedDb(req) ?? (await createClient());
  // The line must be on this call and readable by the caller (0490 holds the same in the insert policy): erasure blanks
  // a call's requests from its lines, so a request on no line would be out of its reach.
  const { data: line, error: lErr } = await db.from("coaching_transcript_segments_current").select("seq").eq("session_id", id).eq("seq", body.seq).limit(1);
  if (lErr) {
    console.error(`[feature-request] line read failed session=${id}: ${lErr.message}`);
    return NextResponse.json({ error: "Couldn't save the feature request." }, { status: 500 });
  }
  if (!line?.length) return NextResponse.json({ error: "That line isn't on this call." }, { status: 404 });
  const { error } = await db.from("feature_requests").insert({ company_id: ctx.companyId, session_id: id, seq: body.seq, at_ms: body.atMs ?? null, title: body.title, actor_id: ctx.userId });
  if (error) {
    if (error.code === "42501" || error.code === "23503") return NextResponse.json({ error: "Call not found." }, { status: 404 });
    if (error.code === "PGRST205" || error.code === "42P01") return NextResponse.json({ error: "Feature requests are waiting on database migration 0488." }, { status: 503 });
    console.error(`[feature-request] save failed session=${id}: ${error.message}`);
    return NextResponse.json({ error: "Couldn't save the feature request." }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
