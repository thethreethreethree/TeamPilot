import { NextRequest, NextResponse } from "next/server";
import { NON_SALES_IN } from "@/lib/coach/v5/nonSalesSubjects";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { fetchAllPagedIn, fetchAllPagedResult } from "@/lib/supabase/paginate";
import { REMOTE_CONTEXTS } from "@/lib/coach/sessionContext";
import { listProspects } from "@/lib/coach/remote/prospects";
import { loadProspectEvents } from "@/lib/coach/remote/prospectEvents";
import { pipelineChanges } from "@/lib/coach/remote/pipelineChanges";
import { mergeFeed, type FeedItem } from "@/lib/coach/remote/activityFeed";

/**
 * GET /api/coach/remote/activity?scope=mine|team&days=1..14 — one feed of what the team did (gap C-CI-88; activityFeed.ts):
 * calls started, deal changes and Engage steps done, replies and meetings booked, newest first. Every read goes through
 * the CALLER's client, so each record's own RLS decides what appears (hidden calls never; a manager's tree for "team").
 * A failed read is a 500, never a quiet feed.
 */
const ENGAGE_ACTIONS = ["complete_step", "replied", "meeting_booked"] as const;

export async function GET(req: NextRequest) {
  const limited = rateLimit(req, { id: "remote-activity", windowMs: 60_000, max: 60 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const sp = req.nextUrl.searchParams;
  const scope = sp.get("scope") ?? "mine";
  if (scope !== "mine" && scope !== "team") return NextResponse.json({ error: "Whose activity?" }, { status: 400 });
  const days = Math.min(14, Math.max(1, Number(sp.get("days")) || 7));
  const repId = scope === "mine" ? ctx.userId : undefined;
  const since = new Date(Date.now() - days * 86_400_000).toISOString();
  const now = new Date().toISOString();
  const db = callerScopedDb(req) ?? (await createClient());
  const fail = (what: string, msg: string) => {
    console.error(`[activity] ${what} read failed user=${ctx.userId}: ${msg}`);
    return NextResponse.json({ error: "Couldn't load the activity." }, { status: 500 });
  };

  const prospects = await listProspects(db, repId, { lite: true });
  if (prospects === null) return fail("prospects", "listProspects");
  const sessions = await fetchAllPagedResult<{ id: string; agent_id: string; client_label: string | null; started_at: string; ended_at: string | null; outcome: string | null }>(
    (a, b) => {
      let q = db.from("coaching_sessions").select("id, agent_id, client_label, started_at, ended_at, outcome").in("context", [...REMOTE_CONTEXTS]).not("session_kind", "in", NON_SALES_IN).gte("started_at", since).order("started_at", { ascending: false }).order("id", { ascending: false });
      if (repId) q = q.eq("agent_id", repId);
      return q.range(a, b);
    },
    { label: "activity sessions", maxRows: 5000 },
  );
  if (sessions.error) return fail("sessions", sessions.error.message);
  const events = await loadProspectEvents(db, prospects.map((p) => p.id));
  if (events === null) return fail("prospect events", "loadProspectEvents");
  const acts = await fetchAllPagedResult<{ id: number; enrolment_id: string; action: string; actor_id: string; created_at: string }>(
    (a, b) => db.from("engage_activities").select("id, enrolment_id, action, actor_id, created_at").in("action", [...ENGAGE_ACTIONS]).gte("created_at", since).order("id").range(a, b),
    { label: "activity engage", maxRows: 5000 },
  );
  if (acts.error) return fail("engage", acts.error.message);
  let enrol = new Map<string, { prospect_id: string; rep_id: string }>();
  const enIds = [...new Set((acts.data ?? []).map((x) => x.enrolment_id))];
  if (enIds.length) {
    try {
      const rows = await fetchAllPagedIn<{ id: string; prospect_id: string; rep_id: string }>(enIds, (chunk, a, b) => db.from("engage_enrolments").select("id, prospect_id, rep_id").in("id", chunk).order("id").range(a, b), { label: "activity enrolments" });
      enrol = new Map(rows.map((r) => [r.id, { prospect_id: r.prospect_id, rep_id: r.rep_id }]));
    } catch (e) {
      return fail("enrolments", e instanceof Error ? e.message : String(e));
    }
  }

  const byId = new Map(prospects.map((p) => [p.id, p]));
  const items: FeedItem[] = [
    ...(sessions.data ?? []).map((s): FeedItem => ({ kind: "call", at: s.started_at, repId: s.agent_id, sessionId: s.id, label: s.client_label, inProgress: !s.ended_at, outcome: s.outcome })),
    ...pipelineChanges(events, since, now).map((c): FeedItem => ({ kind: "deal", at: c.at, prospectId: c.prospectId, name: byId.get(c.prospectId)?.name ?? null, change: c.kind, repId: byId.get(c.prospectId)?.repId ?? null })),
    ...(acts.data ?? []).flatMap((x): FeedItem[] => {
      const en = enrol.get(x.enrolment_id);
      // An enrolment the caller can't see (its RLS) is left out; "mine" keeps only the caller's own enrolments.
      if (!en || (repId && en.rep_id !== repId)) return [];
      return [{ kind: "engage", at: x.created_at, repId: en.rep_id, prospectId: en.prospect_id, name: byId.get(en.prospect_id)?.name ?? null, action: x.action as (typeof ENGAGE_ACTIONS)[number] }];
    }),
  ];
  return NextResponse.json({ ...mergeFeed(items), days, viewerId: ctx.userId });
}
