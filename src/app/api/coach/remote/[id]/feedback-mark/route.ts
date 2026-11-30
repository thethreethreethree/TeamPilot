import { NextRequest, NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { fetchAllPagedResult } from "@/lib/supabase/paginate";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { readBody } from "@/lib/api/validate";
import { requireSalesCoachManager } from "@/lib/api/requireSalesCoachManager";
import { treeAllowsRepChecked } from "@/lib/api/treeAccess";
import { getSession } from "@/lib/data/salesCoach";
import { isRemoteContext } from "@/lib/coach/sessionContext";
import { inPersonEvents } from "@/lib/coach/remote/feedback";

/**
 * /api/coach/remote/:id/feedback-mark — feedback given in person, marked on a call (RSS Phase 14a, 0415; Gong F16.3).
 *
 *   GET  → { available, canMark, mine, marks: [{ managerId, at }] } — the managers whose latest mark on this call stands.
 *   POST { withdraw?: true } → marks the call as coached in person by the caller, or takes their mark back.
 *
 * Everything goes through the caller's own access: getSession proves they can see the call (a hidden call is a 404),
 * and 0415's insert policy is the gate on who may mark — a Sales Coach manager the reporting tree allows over the rep,
 * never on their own call. The checks here only give a plain reason before the database would refuse.
 *
 * The mark holds no text. It counts as feedback under D8 and answers an open request on the call (feedback.ts).
 */
const MISSING = new Set(["PGRST205", "42P01"]);
const Body = z.object({ withdraw: z.boolean().optional() }).strict();

type Row = { id: number; session_id: string; rep_id: string; manager_id: string; withdrawn: boolean; created_at: string };

async function standing(db: SupabaseClient, sessionId: string) {
  // Every row (the latest per manager decides, so a capped read could keep a mark that was taken back).
  const { data, error } = await fetchAllPagedResult<Row>(
    (f, t) => db.from("call_feedback_marks").select("id, session_id, rep_id, manager_id, withdrawn, created_at").eq("session_id", sessionId).order("id").range(f, t),
    { label: "feedback marks" },
  );
  if (error) return { error };
  return { error: null, marks: inPersonEvents((data ?? []) as Row[]).map((e) => ({ managerId: "managerId" in e ? e.managerId : "", at: e.at.toISOString() })) };
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const limited = rateLimit(req, { id: "remote-feedback-mark-read", windowMs: 60_000, max: 120 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const { id } = await params;
  const db = callerScopedDb(req) ?? (await createClient());
  const session = await getSession(id, db);
  if (!session) return NextResponse.json({ error: "Session not found or not accessible." }, { status: 404 });
  if (!isRemoteContext(session.context)) return NextResponse.json({ available: false });
  const read = await standing(db, id);
  if (read.error) {
    if (MISSING.has(String((read.error as { code?: string }).code))) return NextResponse.json({ available: false });
    console.error(`[feedback-mark] read failed session=${id}: ${read.error.message}`);
    return NextResponse.json({ error: "Couldn't load in-person feedback." }, { status: 500 });
  }
  // Whether to offer the button: a manager over this rep, on someone else's finished call. The database checks again.
  let canMark = false;
  if (session.agentId !== ctx.userId && session.status !== "active" && (await requireSalesCoachManager(req))) {
    canMark = (await treeAllowsRepChecked(req, session.agentId)) === true;
  }
  return NextResponse.json({ available: true, canMark, mine: session.agentId === ctx.userId, viewerId: ctx.userId, marks: read.marks });
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const limited = rateLimit(req, { id: "remote-feedback-mark", windowMs: 60_000, max: 20 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const body = await readBody(req, Body);
  if (body instanceof NextResponse) return body;
  const { id } = await params;
  const db = callerScopedDb(req) ?? (await createClient());
  const session = await getSession(id, db);
  if (!session) return NextResponse.json({ error: "Session not found or not accessible." }, { status: 404 });
  if (!isRemoteContext(session.context)) return NextResponse.json({ error: "In-person feedback is marked on phone and video calls." }, { status: 400 });
  if (session.agentId === ctx.userId) return NextResponse.json({ error: "Feedback on your own call is marked by your manager." }, { status: 403 });
  if (session.status === "active") return NextResponse.json({ error: "Finish the call first." }, { status: 409 });
  const { error } = await db.from("call_feedback_marks").insert({
    company_id: session.companyId,
    session_id: id,
    rep_id: session.agentId,
    manager_id: ctx.userId,
    withdrawn: body.withdraw === true,
  });
  if (error) {
    if (error.code === "42501") return NextResponse.json({ error: "Only a manager over this rep can mark feedback given in person." }, { status: 403 });
    if (MISSING.has(String(error.code))) return NextResponse.json({ error: "In-person feedback is waiting on database migration 0415." }, { status: 503 });
    console.error(`[feedback-mark] insert failed session=${id}: ${error.message}`);
    return NextResponse.json({ error: "Couldn't save that." }, { status: 500 });
  }
  const read = await standing(db, id);
  if (read.error) {
    console.error(`[feedback-mark] reread failed session=${id}: ${read.error.message}`);
    return NextResponse.json({ ok: true });
  }
  return NextResponse.json({ ok: true, marks: read.marks });
}
