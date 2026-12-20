import { NextRequest, NextResponse } from "next/server";
import { NON_SALES_IN } from "@/lib/coach/v5/nonSalesSubjects";
import { fetchAllPagedResult } from "@/lib/supabase/paginate";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { REMOTE_CONTEXTS } from "@/lib/coach/sessionContext";
import { clampOffset, dayBounds } from "@/lib/coach/remote/macroMode";
import { listProspects } from "@/lib/coach/remote/prospects";
import { addDays, buildWeek, weekStart, type DealFacts, type Held } from "@/lib/coach/remote/calendar";
import { isRealDay } from "@/lib/datetime/isoDay";
import { dayInZone, dayStartInZone } from "@/lib/datetime/dayOf";

/**
 * GET /api/coach/remote/calendar?week=YYYY-MM-DD&scope=mine|team|<repId>&zone=<IANA>[&tz=<getTimezoneOffset>] — one week of calls
 * booked (open prospects' next call date) and held (remote sessions), Monday first (2026-11-23). Read through the
 * caller's client: "team" is everyone RLS lets the caller see; a rep id outside their tree reads nothing.
 * A failed read is a 500, never an empty week.
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(req: NextRequest) {
  const limited = rateLimit(req, { id: "remote-calendar", windowMs: 60_000, max: 60 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const sp = req.nextUrl.searchParams;
  const week = sp.get("week") ?? "";
  if (!isRealDay(week)) return NextResponse.json({ error: "Which week?" }, { status: 400 });
  const scope = sp.get("scope") ?? "mine";
  if (scope !== "mine" && scope !== "team" && !UUID.test(scope)) return NextResponse.json({ error: "Whose calendar?" }, { status: 400 });
  const repId = scope === "mine" ? ctx.userId : scope === "team" ? undefined : scope;
  const offset = clampOffset(sp.get("tz"));
  // The viewer's IANA zone (review 2026-12-20): one browser offset for the whole week put a call between midnight and
  // 1 AM on the wrong day, or outside the week, in a week across a daylight-saving switch. The offset stays for an
  // older client that sends no zone.
  const zone = validZone(sp.get("zone"));
  const from = weekStart(week);
  const to = addDays(from, 6);
  const db = callerScopedDb(req) ?? (await createClient());

  const start = zone ? dayStartInZone(from, zone) : dayBounds(from, offset)[0];
  const end = zone ? dayStartInZone(addDays(to, 1), zone) : dayBounds(to, offset)[1];
  // Every call of the week, paged (2026-11-23: was capped at 500 — a busy team's week would have lost calls silently).
  const page = (from: number, to: number) => {
    let q = db
      .from("coaching_sessions")
      .select("id, agent_id, client_label, started_at, ended_at, outcome")
      .in("context", [...REMOTE_CONTEXTS])
      .not("session_kind", "in", NON_SALES_IN) // sales calls only (2026-12-15)
      .gte("started_at", start)
      .lt("started_at", end)
      .order("started_at", { ascending: true })
      .order("id", { ascending: true });
    if (repId) q = q.eq("agent_id", repId);
    return q.range(from, to);
  };
  const [prospects, sessions] = await Promise.all([
    listProspects(db, repId, { lite: true }),
    fetchAllPagedResult<{ id: string; agent_id: string; client_label: string | null; started_at: string; ended_at: string | null; outcome: string | null }>(page, { label: "calendar sessions" }),
  ]);
  if (prospects === null || sessions.error) {
    console.error(`[calendar] read failed user=${ctx.userId}: ${sessions.error?.message ?? "prospects"}`);
    return NextResponse.json({ error: "Couldn't load the calendar." }, { status: 500 });
  }
  const rows = sessions.data ?? [];

  // Which prospect each held call belongs to (a call is linked to at most one — 0303's unique session_id).
  const linkOf = new Map<string, string>();
  for (let i = 0; i < rows.length; i += 100) {
    const { data: links, error } = await db.from("remote_prospect_calls").select("session_id, prospect_id").in("session_id", rows.slice(i, i + 100).map((r) => r.id));
    if (error) {
      console.error(`[calendar] call links failed user=${ctx.userId}: ${error.message}`);
      return NextResponse.json({ error: "Couldn't load the calendar." }, { status: 500 });
    }
    for (const l of (links ?? []) as Array<{ session_id: string; prospect_id: string }>) linkOf.set(l.session_id, l.prospect_id);
  }

  // C-CI-86: each entry carries its deal's stage, amount and forecast category, as listProspects read them.
  const dealOf = new Map<string, DealFacts>(
    prospects.map((p) => [p.id, { stage: p.stageLabel, amount: p.amount, category: p.forecastCategory ? { category: p.forecastCategory, label: p.forecastLabel ?? null } : null }]),
  );
  const booked = prospects
    .filter((p) => p.status === "open" && p.nextCallDate && p.nextCallDate >= from && p.nextCallDate <= to)
    .map((p) => ({ day: p.nextCallDate as string, prospectId: p.id, repId: p.repId, name: p.name, organization: p.organization, time: p.nextCallTime, deal: dealOf.get(p.id) ?? null }));
  const nameOf = new Map(prospects.map((p) => [p.id, p.name]));
  const held: Held[] = rows.map((r) => {
    const prospectId = linkOf.get(r.id) ?? null;
    return {
      sessionId: r.id,
      repId: r.agent_id,
      startedAt: r.started_at,
      label: r.client_label,
      outcome: r.outcome,
      prospectId,
      prospectName: prospectId ? (nameOf.get(prospectId) ?? null) : null,
      inProgress: !r.ended_at,
      deal: prospectId ? (dealOf.get(prospectId) ?? null) : null,
    };
  });
  return NextResponse.json({ from, to, days: buildWeek(from, booked, held, zone ? (iso: string) => dayInZone(iso, zone) : offset), viewerId: ctx.userId });
}

/** An IANA zone name the runtime knows, else null. */
function validZone(raw: string | null): string | null {
  if (!raw || raw.length > 64) return null;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: raw });
    return raw;
  } catch {
    return null;
  }
}
