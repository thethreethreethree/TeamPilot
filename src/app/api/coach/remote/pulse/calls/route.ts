import { NextRequest, NextResponse } from "next/server";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { fetchAllPagedResult } from "@/lib/supabase/paginate";
import { PULSE_CALL_DAYS, pulseCalls, type BriefRow, type CallRow, type ObjectionRowLite } from "@/lib/coach/remote/pulseCalls";

/**
 * GET /api/coach/remote/pulse/calls — the last 7 days' calls with their highlights and next steps (Pulse part 2; Gong
 * F30.7 Business pulse "new customer calls"). For the phone app's Pulse and anything else that wants the feed.
 *
 * Every read goes through the CALLER's client (Bearer from the app, cookie on the web): remote_call_briefs' RLS (the
 * rep, or a Sales Coach manager over them; hidden calls never — 0303, 0341) decides which calls appear, and the call,
 * rep-name and deal reads are under their own tables' RLS. Only stored briefs are read — no model call (A39).
 * Each call also carries its objections from the objection tracker (0421), types and handled only.
 * A failed read is a 500, never an empty feed: a quiet week and a broken read must not look the same.
 */
const BRIEF_ROWS = 300;

export async function GET(req: NextRequest) {
  const limited = rateLimit(req, { id: "remote-pulse-calls", windowMs: 60_000, max: 60 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const db = callerScopedDb(req) ?? (await createClient());
  const fail = (what: string, message: string) => {
    console.error(`[pulse-calls] ${what} read failed user=${ctx.userId}: ${message}`);
    return NextResponse.json({ error: "Couldn't load recent calls." }, { status: 500 });
  };

  const since = new Date(Date.now() - PULSE_CALL_DAYS * 86_400_000).toISOString();
  const b = await db
    .from("remote_call_briefs")
    .select("session_id, key_points, next_steps, transcript_version, created_at")
    .gte("created_at", since)
    .order("created_at", { ascending: false })
    .limit(BRIEF_ROWS);
  if (b.error) return fail("briefs", b.error.message);
  const briefs = (b.data ?? []) as BriefRow[];
  const ids = [...new Set(briefs.map((x) => String(x.session_id)))];
  if (!ids.length) return NextResponse.json({ days: PULSE_CALL_DAYS, calls: [] });

  const [c, links, obj] = await Promise.all([
    db.from("coaching_sessions").select("id, agent_id, client_label, started_at").in("id", ids),
    db.from("remote_prospect_calls").select("session_id, prospect_id").in("session_id", ids),
    // The objection tracker's rows (0421): a type and handled yes/no, read under the call's own RLS. Paged, never cut off.
    fetchAllPagedResult<ObjectionRowLite & { id: number }>(
      (f, t) => db.from("call_objections").select("id, session_id, transcript_version, category, handled").in("session_id", ids).order("id").range(f, t),
      { label: "pulse objections" },
    ),
  ]);
  if (c.error) return fail("calls", c.error.message);
  if (links.error) return fail("deal links", links.error.message);
  if (obj.error) return fail("objections", obj.error.message);
  const calls = (c.data ?? []) as CallRow[];

  const repIds = [...new Set(calls.map((x) => String(x.agent_id)))];
  const prospectIds = [...new Set((links.data ?? []).map((l) => String(l.prospect_id)))];
  const [people, prospects] = await Promise.all([
    repIds.length ? db.from("profiles").select("id, full_name").in("id", repIds) : Promise.resolve({ data: [], error: null }),
    prospectIds.length ? db.from("remote_prospects_current").select("id, name").in("id", prospectIds) : Promise.resolve({ data: [], error: null }),
  ]);
  if (people.error) return fail("names", people.error.message);
  if (prospects.error) return fail("deals", prospects.error.message);

  const names = new Map(((people.data ?? []) as Array<{ id: string; full_name: string | null }>).map((p) => [String(p.id), p.full_name]));
  const dealName = new Map(((prospects.data ?? []) as Array<{ id: string; name: string | null }>).map((p) => [String(p.id), p.name]));
  const deals = new Map(((links.data ?? []) as Array<{ session_id: string; prospect_id: string }>).map((l) => [String(l.session_id), dealName.get(String(l.prospect_id)) ?? null]));

  return NextResponse.json({ days: PULSE_CALL_DAYS, calls: pulseCalls({ briefs, calls, names, deals, objections: (obj.data ?? []) as ObjectionRowLite[] }) });
}
