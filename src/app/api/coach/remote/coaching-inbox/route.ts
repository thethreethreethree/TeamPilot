import { fetchAllPagedIn, fetchAllPagedResult } from "@/lib/supabase/paginate";
import { NextRequest, NextResponse } from "next/server";
import { teamFromRequest } from "@/lib/coach/remote/teamScope";
import { hiddenFrom } from "@/lib/coach/remote/hidePhrases";
import { createAdminClient } from "@/lib/supabase/admin";
import { rateLimit } from "@/lib/api/rateLimit";
import { requireSalesCoachManager } from "@/lib/api/requireSalesCoachManager";
import { treeFilterRepsChecked, treeAllowsRepChecked } from "@/lib/api/treeAccess";
import { isRequestOpen, listenedSeconds, loadCoachingEvents } from "@/lib/coach/remote/feedback";

/**
 * GET /api/coach/remote/coaching-inbox — the manager's feedback inbox on Coach Assessment (RSS Phase 4, Gong F16.4).
 *
 * One row per feedback request from a rep the caller may see (reporting tree, 0273 — asked through treeFilterReps
 * because this reads with the service role). Columns: rep, call, asked, note, addressed to you or to "my managers",
 * open/answered (derived — feedback.ts closesUnderEveryPolicy), and how much of the call YOU have played (merged
 * listen ranges; a raw measure that needs no D8 decision). Last 90 days, newest first. Filters run in the panel.
 */
const MISSING = new Set(["PGRST205", "42P01"]);
const DAY = 86_400_000;
/** The newest this many requests this manager may see are listed; `truncated` says when there are more. */
const SHOWN = 300;

export async function GET(req: NextRequest) {
  const limited = rateLimit(req, { id: "remote-coaching-inbox", windowMs: 60_000, max: 60 });
  if (limited) return limited;
  const mgr = await requireSalesCoachManager(req);
  if (!mgr) return NextResponse.json({ error: "Managers only." }, { status: 403 });
  // ?team=<manager> (F10.9 / F16.6): narrow to one manager's team — never wider than the caller's own access.
  const scope = await teamFromRequest(req, createAdminClient, mgr.companyId, (id) => (id === mgr.userId ? Promise.resolve(true) : treeAllowsRepChecked(req, id)));
  if (!scope.ok) return NextResponse.json({ error: scope.error }, { status: scope.status });
  const inTeam = (id: string) => !scope.members || scope.members.has(id);

  const admin = createAdminClient();
  // Every request in the 90 days, THEN the tree and hidden filters, THEN the newest SHOWN (2026-11-26). The read used to
  // stop at the company's newest 300 before keeping this manager's reps, so in a busy company other teams' requests
  // pushed this manager's out of their own inbox.
  const { data: reqRows, error } = await fetchAllPagedResult<{ id: string; session_id: string; requester_id: string; recipient_id: string | null; message: string | null; created_at: string }>(
    (from, to) =>
      admin
        .from("feedback_requests")
        .select("id, session_id, requester_id, recipient_id, message, created_at")
        .eq("company_id", mgr.companyId)
        .gte("created_at", new Date(Date.now() - 90 * DAY).toISOString())
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .range(from, to),
    { label: "coaching inbox", maxRows: 50_000 },
  );
  if (error) {
    if (MISSING.has(String((error as { code?: string }).code)) || /PGRST205|42P01|does not exist/.test(error.message)) {
      return NextResponse.json({ available: false, reason: "The coaching inbox is waiting on database migration 0278." });
    }
    console.error(`[coaching-inbox] read failed company=${mgr.companyId}: ${error.message}`);
    return NextResponse.json({ error: "Couldn't load the coaching inbox." }, { status: 500 });
  }
  type Row = { id: string; session_id: string; requester_id: string; recipient_id: string | null; message: string | null; created_at: string };
  const all = (reqRows ?? []) as Row[];
  // A failed tree check is not "nobody on your team" (review 2026-12-14): the checked form, and a 503 to retry instead of an empty view.
  const visibleIds = await treeFilterRepsChecked(req, [...new Set(all.map((r) => String(r.requester_id)))]);
  if (visibleIds === null) return NextResponse.json({ error: "Couldn't check your team right now. Try again." }, { status: 503 });
  const visible = new Set(visibleIds);
  const inTree = all.filter((r) => visible.has(String(r.requester_id)) && inTeam(String(r.requester_id)) && String(r.requester_id) !== mgr.userId);
  // 0337: a call a company phrase hid from this manager leaves the inbox — its label and link would name a call the
  // database refuses them. The verdict is the database's (hiddenFrom → rss_call_hidden_for); a failed check is a 500.
  let hidden: Set<string>;
  try {
    hidden = await hiddenFrom(admin, inTree.map((r) => String(r.session_id)), mgr.userId);
  } catch (e) {
    console.error(`[coaching-inbox] hidden check failed: ${e instanceof Error ? e.message : String(e)}`);
    return NextResponse.json({ error: "Couldn't load the coaching inbox." }, { status: 500 });
  }
  const visibleRows = inTree.filter((r) => !hidden.has(String(r.session_id)));
  const truncated = visibleRows.length > SHOWN;
  const rows = visibleRows.slice(0, SHOWN);
  if (rows.length === 0) return NextResponse.json({ available: true, items: [] });

  const sessionIds = [...new Set(rows.map((r) => String(r.session_id)))];
  const repIds = [...new Set(rows.map((r) => String(r.requester_id)))];

  // A failed coaching read throws (FeedbackReadError): every request would otherwise read as still OPEN.
  let loaded;
  try {
    // Up to SHOWN calls: each read goes IN_CHUNK ids a request (a longer list makes a URL the gateway refuses) and is
    // paged by its unique id to the end (a manager's listen ranges on 300 calls can pass the 1000-row cap, and
    // "you listened" would undercount). A failed read throws to the 500 below instead of showing blanks or 0 s.
    loaded = await Promise.all([
      fetchAllPagedIn<{ id: string; client_label: string | null; context: string; started_at: string }>(
        sessionIds,
        (chunk, f, t) => admin.from("coaching_sessions").select("id, client_label, context, started_at").eq("company_id", mgr.companyId).in("id", chunk).order("id").range(f, t),
        { label: "inbox calls" },
      ),
      fetchAllPagedIn<{ id: string; full_name: string | null }>(
        repIds,
        (chunk, f, t) => admin.from("profiles").select("id, full_name").eq("company_id", mgr.companyId).in("id", chunk).order("id").range(f, t),
        { label: "inbox reps" },
      ),
      loadCoachingEvents(admin, mgr.companyId, sessionIds),
      fetchAllPagedIn<{ session_id: string; from_ms: number; to_ms: number }>(
        sessionIds,
        (chunk, f, t) => admin.from("listen_events").select("id, session_id, from_ms, to_ms").eq("company_id", mgr.companyId).eq("listener_id", mgr.userId).in("session_id", chunk).order("id").range(f, t),
        { label: "inbox listens" },
      ),
    ]);
  } catch (e) {
    console.error(`[coaching-inbox] coaching read failed: ${e instanceof Error ? e.message : String(e)}`);
    return NextResponse.json({ error: "Couldn't load the coaching inbox." }, { status: 500 });
  }
  const [sessions, reps, events, listens] = loaded;

  const sessionById = new Map(sessions.map((s) => [String(s.id), s]));
  const nameById = new Map(reps.map((p) => [String(p.id), p.full_name]));
  const rangesBySession = new Map<string, [number, number][]>();
  for (const l of listens) {
    const k = String(l.session_id);
    rangesBySession.set(k, [...(rangesBySession.get(k) ?? []), [Number(l.from_ms), Number(l.to_ms)]]);
  }

  const items = rows.map((r) => {
    const s = sessionById.get(String(r.session_id));
    return {
      id: r.id,
      sessionId: r.session_id,
      repId: r.requester_id,
      repName: nameById.get(String(r.requester_id)) ?? null,
      callLabel: s?.client_label ?? null,
      context: s?.context ?? null,
      callStartedAt: s?.started_at ?? null,
      askedAt: r.created_at,
      message: r.message,
      toYou: r.recipient_id === null || r.recipient_id === mgr.userId,
      toNamedManager: r.recipient_id !== null,
      open: isRequestOpen(
        { sessionId: String(r.session_id), managerId: r.recipient_id, requesterId: String(r.requester_id), createdAt: new Date(r.created_at) },
        events,
      ),
      youListenedSeconds: Math.round(listenedSeconds(rangesBySession.get(String(r.session_id)) ?? [])),
    };
  });
  return NextResponse.json({ available: true, items, truncated });
}
