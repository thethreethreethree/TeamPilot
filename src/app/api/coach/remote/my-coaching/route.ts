import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { REMOTE_CONTEXTS } from "@/lib/coach/sessionContext";
import { isRequestOpen, loadCoachingEvents, requestAnsweredAt } from "@/lib/coach/remote/feedback";
import { fetchAllPagedIn, fetchAllPagedResult } from "@/lib/supabase/paginate";
import { NON_SALES_IN } from "@/lib/coach/v5/nonSalesSubjects";

/**
 * GET /api/coach/remote/my-coaching — the caller's own week for "Your coaching this week" on Remote Sales → Today
 * (2026-11-23, routine.ts repRoutineSteps; ledger F16.12, the self-coaching half).
 *
 *   answers: { answered, waiting, newestSessionId } | null — the caller's feedback requests (last 30 days): how many
 *            were answered in the last 7 days and NOT yet seen (an answer after the rep's latest view of that call,
 *            feedback_answer_views 0321), and how many are still open. Answered/open is the coaching inbox's own
 *            rule (feedback.ts isRequestOpen / requestAnsweredAt over loadCoachingEvents), so the rep and the manager
 *            never disagree about a request (§2.2).
 *   notes:   { without, newestSessionId } | null — the caller's finished phone/video calls in the last 7 days with no
 *            note written by them (call_notes, 0316).
 * Each part is null when its read failed — a failed read is not "nothing waiting" (§3.4). Only the caller's own rows:
 * every read is pinned to their company and to them as requester / rep / author. Practice comes from assignments.
 */
const DAY = 86_400_000;
const MISSING = new Set(["PGRST205", "42P01"]);

export async function GET(req: NextRequest) {
  const limited = rateLimit(req, { id: "remote-my-coaching", windowMs: 60_000, max: 60 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const admin = createAdminClient();
  const now = Date.now();
  const weekAgo = now - 7 * DAY;
  return NextResponse.json({ answers: await answers(admin, ctx, weekAgo, now), notes: await notes(admin, ctx, weekAgo) });
}

type Ctx = { userId: string; companyId: string };
type Admin = ReturnType<typeof createAdminClient>;

async function answers(admin: Admin, ctx: Ctx, weekAgo: number, now: number) {
  // Every request of the last 30 days, paged by id (review 2026-12-20: an unordered 500 counted an arbitrary subset).
  const { data, error } = await fetchAllPagedResult<{ session_id: string; recipient_id: string | null; created_at: string }>(
    (from, to) =>
      admin
        .from("feedback_requests")
        .select("session_id, recipient_id, created_at, id")
        .eq("company_id", ctx.companyId)
        .eq("requester_id", ctx.userId)
        .gte("created_at", new Date(now - 30 * DAY).toISOString())
        .order("id")
        .range(from, to),
    { label: "feedback requests", maxRows: 20_000 },
  );
  if (error) {
    if (MISSING.has(String((error as { code?: string }).code))) return { answered: 0, waiting: 0, newestSessionId: null };
    console.error(`[my-coaching] request read failed: ${error.message}`);
    return null;
  }
  const rows = (data ?? []) as Array<{ session_id: string; recipient_id: string | null; created_at: string }>;
  if (rows.length === 0) return { answered: 0, waiting: 0, newestSessionId: null };
  let events;
  try {
    events = await loadCoachingEvents(admin, ctx.companyId, [...new Set(rows.map((r) => String(r.session_id)))]);
  } catch (e) {
    console.error(`[my-coaching] coaching read failed: ${e instanceof Error ? e.message : String(e)}`);
    return null;
  }
  // When the rep last saw each call's answer (0321). Before the migration: never seen (today's behaviour).
  // Chunked and paged (audit 2026-12-15): up to 500 calls went into one URL, past the gateway's ~396-id limit.
  let views: Array<{ session_id: string; seen_at: string }> = [];
  try {
    views = await fetchAllPagedIn<{ session_id: string; seen_at: string }>(
      [...new Set(rows.map((r) => String(r.session_id)))],
      (chunk, from, to) =>
        admin
          .from("feedback_answer_views")
          .select("session_id, seen_at, id")
          .eq("company_id", ctx.companyId)
          .eq("rep_id", ctx.userId)
          .in("session_id", chunk)
          .order("id", { ascending: true })
          .range(from, to),
      { label: "feedback answer views" },
    );
  } catch (e) {
    if (!MISSING.has(String((e as { code?: string }).code))) {
      console.error(`[my-coaching] view read failed: ${e instanceof Error ? e.message : String(e)}`);
      return null;
    }
  }
  const lastSeen = new Map<string, number>();
  for (const v of views) {
    const t = Date.parse(v.seen_at);
    if (t > (lastSeen.get(String(v.session_id)) ?? 0)) lastSeen.set(String(v.session_id), t);
  }
  let answered = 0;
  let waiting = 0;
  let newest: { at: number; sessionId: string } | null = null;
  for (const r of rows) {
    const request = { sessionId: String(r.session_id), managerId: r.recipient_id, requesterId: ctx.userId, createdAt: new Date(r.created_at) };
    if (isRequestOpen(request, events)) {
      waiting++;
      continue;
    }
    const at = requestAnsweredAt(request, events)?.getTime() ?? 0;
    if (at < weekAgo) continue;
    if ((lastSeen.get(request.sessionId) ?? 0) >= at) continue; // seen since it was answered
    answered++;
    if (!newest || at > newest.at) newest = { at, sessionId: request.sessionId };
  }
  return { answered, waiting, newestSessionId: newest?.sessionId ?? null };
}

async function notes(admin: Admin, ctx: Ctx, weekAgo: number) {
  // Every sales call of the last 7 days (review 2026-12-20): it read the newest 100 and counted meetings and huddles
  // (a video meeting has context video too) as calls with no note. Paged; a failed page is "couldn't check", not zero.
  const { data: calls, error } = await fetchAllPagedResult<{ id: string; started_at: string }>(
    (from, to) =>
      admin
        .from("coaching_sessions")
        .select("id, started_at")
        .eq("company_id", ctx.companyId)
        .eq("agent_id", ctx.userId)
        .in("context", [...REMOTE_CONTEXTS])
        .not("session_kind", "in", NON_SALES_IN)
        .in("status", ["ended", "reviewed"])
        .gte("started_at", new Date(weekAgo).toISOString())
        .order("started_at", { ascending: false })
        .order("id", { ascending: false })
        .range(from, to),
    { label: "my calls this week", maxRows: 20_000 },
  );
  if (error) {
    console.error(`[my-coaching] call read failed: ${error.message}`);
    return null;
  }
  const list = (calls ?? []) as Array<{ id: string; started_at: string }>;
  if (list.length === 0) return { without: 0, newestSessionId: null };
  let noted: Array<{ session_id: string }>;
  try {
    noted = await fetchAllPagedIn<{ session_id: string }>(
      list.map((c) => String(c.id)),
      (chunk, from, to) =>
        admin.from("call_notes").select("session_id, id").eq("company_id", ctx.companyId).eq("author_id", ctx.userId).in("session_id", chunk).order("id").range(from, to),
      { label: "my call notes" },
    );
  } catch (e) {
    if (!MISSING.has(String((e as { code?: string }).code))) console.error(`[my-coaching] note read failed: ${e instanceof Error ? e.message : String(e)}`);
    return null;
  }
  const has = new Set(noted.map((n) => String(n.session_id)));
  const without = list.filter((c) => !has.has(String(c.id)));
  return { without: without.length, newestSessionId: without[0]?.id ?? null };
}
