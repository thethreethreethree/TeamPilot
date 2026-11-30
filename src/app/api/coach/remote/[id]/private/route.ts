import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { rateLimit } from "@/lib/api/rateLimit";
import { readBody } from "@/lib/api/validate";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { recordAudit } from "@/lib/audit/recordAudit";
import { createAdminClient } from "@/lib/supabase/admin";
import { getSession } from "@/lib/data/salesCoach";
import { isRemoteContext } from "@/lib/coach/sessionContext";

/**
 * /api/coach/remote/:id/private — a rep makes one of their calls private (RSS Phase 15c, 0418; Gong F9.19).
 *   GET  → { available, private, canSet } — whether the call is private now, and whether the caller may change it.
 *   POST { private: boolean } → makes it private (only the rep and company admins see it) or visible again. Audited.
 *
 * Through the caller's own client: the call is opened with getSession (RLS), and 0418's insert policy is the gate —
 * only the call's own rep, on a phone or video call. Privacy is then the hide verdict's (rss_call_hidden_for), so every
 * list, search, export and AI read honours it with no rule here.
 */
const Body = z.object({ private: z.boolean() }).strict();
const MISSING = new Set(["PGRST205", "42P01"]);

async function latest(db: Awaited<ReturnType<typeof createClient>>, id: string) {
  return db.from("call_private_marks").select("private").eq("session_id", id).order("id", { ascending: false }).limit(1).maybeSingle();
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const limited = rateLimit(req, { id: "call-private-read", windowMs: 60_000, max: 120 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const { id } = await params;
  const db = callerScopedDb(req) ?? (await createClient());
  const session = await getSession(id, db);
  if (!session) return NextResponse.json({ error: "Call not found or not accessible." }, { status: 404 });
  if (!isRemoteContext(session.context)) return NextResponse.json({ available: false });
  const { data, error } = await latest(db, id);
  if (error) {
    if (MISSING.has(String(error.code))) return NextResponse.json({ available: false });
    console.error(`[call-private] read failed session=${id}: ${error.message}`);
    return NextResponse.json({ error: "Couldn't check whether this call is private." }, { status: 500 });
  }
  return NextResponse.json({ available: true, private: data?.private === true, canSet: session.agentId === ctx.userId });
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const limited = rateLimit(req, { id: "call-private-write", windowMs: 60_000, max: 20 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const body = await readBody(req, Body);
  if (body instanceof NextResponse) return body;
  const { id } = await params;
  const db = callerScopedDb(req) ?? (await createClient());
  const session = await getSession(id, db);
  if (!session) return NextResponse.json({ error: "Call not found or not accessible." }, { status: 404 });
  if (session.agentId !== ctx.userId) return NextResponse.json({ error: "Only the rep on this call can make it private." }, { status: 403 });
  if (!isRemoteContext(session.context)) return NextResponse.json({ error: "Phone and video calls can be made private." }, { status: 400 });
  const { error } = await db.from("call_private_marks").insert({ company_id: session.companyId, session_id: id, rep_id: ctx.userId, private: body.private });
  if (error) {
    if (error.code === "42501") return NextResponse.json({ error: "Only the rep on this call can make it private." }, { status: 403 });
    if (MISSING.has(String(error.code))) return NextResponse.json({ error: "Private calls are waiting on database migration 0418." }, { status: 503 });
    console.error(`[call-private] write failed session=${id}: ${error.message}`);
    return NextResponse.json({ error: "Couldn't change that." }, { status: 500 });
  }
  await recordAudit(createAdminClient(), { companyId: session.companyId, actorId: ctx.userId, action: body.private ? "call.private" : "call.unprivate", objectType: "coaching_session", objectId: id, meta: {} });
  return NextResponse.json({ ok: true, private: body.private });
}
