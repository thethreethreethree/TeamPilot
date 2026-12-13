import { NextRequest, NextResponse } from "next/server";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { listProspects } from "@/lib/coach/remote/prospects";
import { fetchAllPagedResult } from "@/lib/supabase/paginate";
import { ACTIVITY_WEEKS, bucketActivity, type ActivityKind } from "@/lib/coach/remote/revenue/dealActivity";

/**
 * GET /api/coach/remote/prospects/activity?repId= — each deal's activity by week over the last ACTIVITY_WEEKS weeks, for
 * the deal board's Activity column (gap C-DEAL-06). Same pipeline scope as /api/coach/remote/prospects (own by default,
 * a report's id, or "team").
 *
 * Every read goes through the CALLER's client: a call counts only if this person may open it (calls' RLS, the tree,
 * hidden calls), and logged activities follow the deal's own RLS (0438). Ids go in chunks of 150; a failed read is a
 * 500, never a board of quiet deals.
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CHUNK = 150;

export async function GET(req: NextRequest) {
  const limited = rateLimit(req, { id: "remote-prospect-activity", windowMs: 60_000, max: 30 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const db = callerScopedDb(req) ?? (await createClient());
  const asked = new URL(req.url).searchParams.get("repId");
  if (asked && asked !== "team" && !UUID.test(asked)) return NextResponse.json({ error: "Unknown rep." }, { status: 400 });
  const repId = asked === "team" ? undefined : asked || ctx.userId;
  const fail = (what: string, msg: string) => {
    console.error(`[prospect-activity] ${what} failed: ${msg}`);
    return NextResponse.json({ error: "Couldn't load the deals' activity." }, { status: 500 });
  };

  const prospects = await listProspects(db, repId);
  if (prospects === null) return fail("prospects", "listProspects");
  const dealIds = prospects.map((p) => p.id);
  const now = Date.now();
  if (!dealIds.length) return NextResponse.json({ weeks: ACTIVITY_WEEKS, asOf: new Date(now).toISOString(), activity: {} });
  const since = new Date(now - ACTIVITY_WEEKS * 7 * 86_400_000).toISOString();

  const links: Array<{ prospect_id: string; session_id: string }> = [];
  const logged: Array<{ prospectId: string; kind: ActivityKind; occurredAt: string }> = [];
  for (let i = 0; i < dealIds.length; i += CHUNK) {
    const part = dealIds.slice(i, i + CHUNK);
    const l = await fetchAllPagedResult<{ id: number; prospect_id: string; session_id: string }>(
      (from, to) => db.from("remote_prospect_calls").select("id, prospect_id, session_id").in("prospect_id", part).order("id").range(from, to),
      { label: "activity calls", maxRows: 100_000 },
    );
    if (l.error) return fail("calls", l.error.message);
    links.push(...(l.data ?? []).map((r) => ({ prospect_id: String(r.prospect_id), session_id: String(r.session_id) })));
    const a = await fetchAllPagedResult<{ id: number; prospect_id: string; kind: ActivityKind; occurred_at: string }>(
      (from, to) => db.from("deal_activities").select("id, prospect_id, kind, occurred_at").in("prospect_id", part).gte("occurred_at", since).order("id").range(from, to),
      { label: "activity logged", maxRows: 100_000 },
    );
    if (a.error) return fail("logged", a.error.message);
    logged.push(...(a.data ?? []).map((r) => ({ prospectId: String(r.prospect_id), kind: r.kind, occurredAt: r.occurred_at })));
  }

  // When each linked call happened — only calls this person may open come back (RLS), and only recent ones matter.
  const startedAt = new Map<string, string>();
  const sessionIds = [...new Set(links.map((l) => l.session_id))];
  for (let i = 0; i < sessionIds.length; i += CHUNK) {
    const s = await fetchAllPagedResult<{ id: string; started_at: string }>(
      (from, to) => db.from("coaching_sessions").select("id, started_at").in("id", sessionIds.slice(i, i + CHUNK)).gte("started_at", since).order("id").range(from, to),
      { label: "activity call dates", maxRows: 100_000 },
    );
    if (s.error) return fail("call dates", s.error.message);
    for (const r of s.data ?? []) startedAt.set(String(r.id), r.started_at);
  }
  const calls = links.flatMap((l) => (startedAt.has(l.session_id) ? [{ prospectId: l.prospect_id, startedAt: startedAt.get(l.session_id)! }] : []));
  return NextResponse.json({ weeks: ACTIVITY_WEEKS, asOf: new Date(now).toISOString(), activity: bucketActivity(dealIds, calls, logged, now) });
}
