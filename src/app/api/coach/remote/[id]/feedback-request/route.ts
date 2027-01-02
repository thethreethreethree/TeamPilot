import { NextRequest, NextResponse } from "next/server";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { getSession } from "@/lib/data/salesCoach";
import { isRemoteContext } from "@/lib/coach/sessionContext";
import { isRequestOpen, loadCoachingEvents } from "@/lib/coach/remote/feedback";
import { notifyFeedbackRequested } from "@/lib/coach/gamification/notify";
import { readJsonObject } from "@/lib/api/readJsonObject";
import { callErasedResponse, isCallErasedRefusal } from "@/lib/coach/erasedRefusal";

/**
 * /api/coach/remote/:id/feedback-request — a rep asks for feedback on their own phone/video call (RSS Phase 4,
 * Gong F16.1; migration 0278).
 *
 *   GET  → { available, requests: [{ id, createdAt, message, open }] } for this session (button state).
 *   POST { message? } → stores the request, rings the bell (0279), returns it.
 *
 * WHO MAY ASK. Only the session's own rep (getSession through the caller's client proves they can see it; the
 * agent id proves it is theirs), only on a finished phone/video call (D1). One open request per call: asking
 * again while one is open is refused with the reason, so a manager is not stacked with the same ask.
 *
 * TO WHOM. Anyone above the rep in the reporting tree (F16.1 "anyone above you", 2026-12-06): POST { recipientId } must
 * be one of the rep's own managers, walked up from manager_id; anyone else is refused. Without a choice it is the rep's
 * manager_id; with no manager set, null = "my managers" (0278 header). GET gives the rep that chain by name (`askable`).
 * Read with the service role, pinned to the company (INV29); a missing column (0272 not applied) means no chain and
 * null, today's behaviour. A higher-up already sees the rep's calls at any depth (rss_can_view_rep, 0272).
 *
 * Open/closed is derived (feedback.ts closesUnderEveryPolicy), never stored.
 */
const MISSING = new Set(["PGRST205", "42P01", "42703", "PGRST204"]);
/** A reporting tree deeper than this is cut off (the 0272 trigger already refuses loops; this only bounds the walk). */
const MAX_CHAIN = 20;

/**
 * The rep's managers, nearest first: manager_id, then theirs, and so on. One company-pinned read per level; stops at the
 * top, at a loop, or at MAX_CHAIN. Empty when no manager is set or the column is missing (0272 not applied).
 */
async function managersAbove(companyId: string, managerId: string | null, repId: string): Promise<Array<{ id: string; name: string }>> {
  const admin = createAdminClient();
  const out: Array<{ id: string; name: string }> = [];
  let cur = managerId;
  while (cur && cur !== repId && !out.some((m) => m.id === cur) && out.length < MAX_CHAIN) {
    const { data, error } = await admin
      .from("profiles")
      .select("id, full_name, manager_id")
      .eq("company_id", companyId)
      .eq("id", cur)
      .maybeSingle();
    // A failed read throws (review 2026-12-21): stopping here silently shortened the list of managers the rep could ask.
    if (error) throw new Error(`manager chain read failed: ${error.message}`);
    if (!data) break;
    out.push({ id: String(data.id), name: (data.full_name as string | null) ?? "Unnamed manager" });
    cur = (data.manager_id as string | null) ?? null;
  }
  return out;
}

async function repProfile(companyId: string, repId: string): Promise<{ name: string | null; managerId: string | null }> {
  const admin = createAdminClient();
  const { data, error } = await admin.from("profiles").select("full_name, manager_id").eq("company_id", companyId).eq("id", repId).maybeSingle();
  if (!error && data) return { name: (data.full_name as string | null) ?? null, managerId: (data.manager_id as string | null) ?? null };
  if (error && MISSING.has(String(error.code))) {
    const { data: d2, error: e2 } = await admin.from("profiles").select("full_name").eq("company_id", companyId).eq("id", repId).maybeSingle();
    if (e2) throw new Error(`rep profile read failed: ${e2.message}`);
    return { name: (d2?.full_name as string | null) ?? null, managerId: null };
  }
  // Any other failure throws (review 2026-12-21): answering "no manager" sent the request to every manager, and turned a
  // chosen manager into "you can ask your own managers only".
  if (error) throw new Error(`rep profile read failed: ${error.message}`);
  return { name: null, managerId: null };
}

async function readRequests(companyId: string, sessionId: string) {
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("feedback_requests")
    .select("id, requester_id, recipient_id, message, created_at")
    .eq("company_id", companyId)
    .eq("session_id", sessionId)
    .order("created_at", { ascending: true });
  if (error) return { error, requests: [] };
  const rows = (data ?? []) as Array<{ id: string; requester_id: string; recipient_id: string | null; message: string | null; created_at: string }>;
  let events: Awaited<ReturnType<typeof loadCoachingEvents>> = [];
  try {
    events = rows.length ? await loadCoachingEvents(admin, companyId, [sessionId]) : [];
  } catch (e) {
    // Never "open" because the answer couldn't be read.
    return { error: { code: "FEEDBACK_READ", message: e instanceof Error ? e.message : String(e) }, requests: [] };
  }
  return {
    error: null,
    requests: rows.map((r) => ({
      id: r.id,
      createdAt: r.created_at,
      message: r.message,
      toNamedManager: r.recipient_id !== null,
      recipientId: r.recipient_id,
      open: isRequestOpen(
        { sessionId, managerId: r.recipient_id, requesterId: r.requester_id, createdAt: new Date(r.created_at) },
        events,
      ),
    })),
  };
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const limited = rateLimit(req, { id: "remote-feedback-request-read", windowMs: 60_000, max: 120 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const { id } = await params;
  const session = await getSession(id, callerScopedDb(req) ?? (await createClient()));
  if (!session) return NextResponse.json({ error: "Session not found or not accessible." }, { status: 404 });

  const read = await readRequests(session.companyId, id);
  if (read.error) {
    if (MISSING.has(String(read.error.code))) {
      return NextResponse.json({ available: false, reason: "Feedback requests are not available on this account yet." });
    }
    console.error(`[feedback-request] read failed session=${id}: ${read.error.message}`);
    return NextResponse.json({ error: "Couldn't load feedback requests." }, { status: 500 });
  }
  const mine = session.agentId === ctx.userId;
  // The rep's own managers, for "Ask" (only the rep sees this; a manager reading the call gets no tree).
  let askable: Array<{ id: string; name: string }> = [];
  if (mine) {
    try {
      askable = await managersAbove(session.companyId, (await repProfile(session.companyId, ctx.userId)).managerId, ctx.userId);
    } catch (e) {
      console.error(`[feedback-request] managers read failed session=${id}: ${e instanceof Error ? e.message : String(e)}`);
      return NextResponse.json({ error: "Couldn't load feedback requests." }, { status: 500 });
    }
  }
  return NextResponse.json({ available: true, mine, requests: read.requests, askable });
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const limited = rateLimit(req, { id: "remote-feedback-request", windowMs: 60_000, max: 10 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const { id } = await params;

  let body: { message?: unknown; recipientId?: unknown } = {};
  try {
    body = await readJsonObject(req);
  } catch {
    body = {};
  }
  const message = typeof body.message === "string" && body.message.trim() ? body.message.trim() : null;
  if (message && message.length > 2000) {
    return NextResponse.json({ error: "Keep the note under 2000 characters." }, { status: 400 });
  }

  const session = await getSession(id, callerScopedDb(req) ?? (await createClient()));
  if (!session) return NextResponse.json({ error: "Session not found or not accessible." }, { status: 404 });
  if (session.agentId !== ctx.userId) {
    return NextResponse.json({ error: "Only the rep on this call can ask for feedback on it." }, { status: 403 });
  }
  if (!isRemoteContext(session.context)) {
    return NextResponse.json({ error: "Feedback requests are for phone and video calls." }, { status: 400 });
  }
  if (session.status === "active") {
    return NextResponse.json({ error: "Finish the call first, then ask for feedback." }, { status: 409 });
  }

  const existing = await readRequests(session.companyId, id);
  if (existing.error) {
    if (MISSING.has(String(existing.error.code))) {
      return NextResponse.json({ error: "Feedback requests are not available on this account yet." }, { status: 503 });
    }
    console.error(`[feedback-request] read failed session=${id}: ${existing.error.message}`);
    return NextResponse.json({ error: "Couldn't check earlier requests." }, { status: 500 });
  }
  if (existing.requests.some((r) => r.open)) {
    return NextResponse.json({ error: "You've already asked for feedback on this call — it's still open." }, { status: 409 });
  }

  const admin = createAdminClient();
  const chosen = typeof body.recipientId === "string" && body.recipientId.trim() ? body.recipientId.trim() : null;
  let repName: string | null;
  let recipientId: string | null;
  try {
    const rep = await repProfile(session.companyId, ctx.userId);
    repName = rep.name;
    recipientId = rep.managerId;
    if (chosen && chosen !== rep.managerId) {
      // Only someone above the rep in the tree: never a peer, a report, or someone in another company.
      const chain = await managersAbove(session.companyId, rep.managerId, ctx.userId);
      if (!chain.some((m) => m.id === chosen)) {
        return NextResponse.json({ error: "You can ask your own managers only — anyone above you on the team." }, { status: 400 });
      }
      recipientId = chosen;
    }
  } catch (e) {
    // Who to ask is unknown: nothing is sent, rather than a request to every manager (review 2026-12-21).
    console.error(`[feedback-request] managers read failed session=${id}: ${e instanceof Error ? e.message : String(e)}`);
    return NextResponse.json({ error: "Couldn't check who to ask — try again." }, { status: 500 });
  }

  const { data: inserted, error } = await admin
    .from("feedback_requests")
    .insert({ company_id: session.companyId, session_id: id, requester_id: ctx.userId, recipient_id: recipientId, message })
    .select("id, created_at")
    .maybeSingle();
  // A message about an erased call is never stored (0618).
  if (isCallErasedRefusal(error)) return callErasedResponse();
  if (error || !inserted) {
    if (error && MISSING.has(String(error.code))) {
      return NextResponse.json({ error: "Feedback requests are not available on this account yet." }, { status: 503 });
    }
    console.error(`[feedback-request] insert failed session=${id}: ${error?.message ?? "no row"}`);
    return NextResponse.json({ error: "Couldn't send the request." }, { status: 500 });
  }

  const notified = await notifyFeedbackRequested({
    companyId: session.companyId,
    repId: ctx.userId,
    repName,
    sessionId: id,
    recipientId,
    message,
  });
  return NextResponse.json({
    request: { id: inserted.id, createdAt: inserted.created_at, message, toNamedManager: recipientId !== null, recipientId, open: true },
    notified,
  });
}
