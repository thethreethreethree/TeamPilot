import { getScheduleSettings } from "@/lib/schedule/settings";
import { fetchAllPagedInResult } from "@/lib/supabase/paginate";
import { NextRequest, NextResponse } from "next/server";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { computeAdoption, currentGoal, dealAdoption, goalStatus } from "@/lib/coach/remote/adoption";
import { readAdoptionInputs } from "@/lib/coach/remote/adoptionRead";
import { trackerListensSince } from "@/lib/coach/remote/trackers";
import { salesCoachManagerOrRefusal } from "@/lib/api/requireSalesCoachManager";
import { treeFilterRepsChecked } from "@/lib/api/treeAccess";
import { companyPeople, teamMembers, teamsIn } from "@/lib/coach/remote/teamScope";
import { createAdminClient } from "@/lib/supabase/admin";
import { unreadFor } from "@/lib/coach/remote/smartScans";

/**
 * GET /api/coach/remote/trackers/adoption-board?days=30|90 — every active tracked message on one board: its share of
 * calls, its goal and whether it's on target (2026-11-23; ledger F18.1 "Initiative board"). The same reads and rules
 * as one tracker's Adoption view (adoptionRead.ts, adoption.ts), done once for all trackers. Caller's client: a
 * manager's tree, a rep's own calls. A failed read is a 500.
 *
 * ?basis=deals (RSS Phase 17b/17c; F18.1, F18.2, F18.5): each message's share of DEALS with a counted call where it was
 * said on at least one, and the win rate of those now closed, said vs. not said (dealAdoption).
 *
 * ?by=team (2026-11-26; ledger F18.4 "adoption by team"): managers only — each message's share of calls per team (a
 * manager and everyone below them), for the teams whose manager the caller's reporting tree allows. The service role
 * only reads the org chart (who reports to whom); every call and hit is still read through the caller's client.
 */
export async function GET(req: NextRequest) {
  const limited = rateLimit(req, { id: "tracker-adoption-board", windowMs: 60_000, max: 20 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const days = req.nextUrl.searchParams.get("days") === "30" ? 30 : 90;
  const db = callerScopedDb(req) ?? (await createClient());
  const fail = (what: string, msg?: string) => {
    console.error(`[adoption-board] ${what} failed company=${ctx.companyId}: ${msg ?? ""}`);
    return NextResponse.json({ error: "Couldn't build the adoption board." }, { status: 500 });
  };

  const { data: trackers, error: tErr } = await db.from("keyword_trackers_live").select("id, name, created_at, live_at, starts_on, ends_on, channels, stages, kind") /* 0352: live only; 0420 stages; 0561 kind; 0562 live_at */.order("name").limit(200);
  if (tErr) {
    if (["PGRST205", "42P01"].includes(String(tErr.code))) return NextResponse.json({ days, rows: [] });
    return fail("trackers", tErr.message);
  }
  const list = (trackers ?? []) as Array<{ id: string; name: string; created_at: string; live_at?: string | null; starts_on?: string | null; ends_on?: string | null; channels?: string[] | null; stages?: string[] | null; kind?: string | null }>;
  if (!list.length) return NextResponse.json({ days, rows: [] });

  const windowStart = Date.now() - days * 86_400_000;
  // From when each went live (0562): a draft's days were never listened to.
  const startOf = (t: { created_at: string; live_at?: string | null }) => new Date(Math.max(Date.parse(trackerListensSince(t)), windowStart)).toISOString();
  const earliest = list.map(startOf).sort()[0]!;
  // A staged tracker (0420) counts only calls at its stages, so the calls carry their deal's stage when any tracker has them.
  const staged = list.some((t) => t.stages && t.stages.length);
  // A smart tracker (0329) leaves out the calls its AI read failed on or didn't run on (0561).
  const inputs = await readAdoptionInputs(db, list.map((t) => t.id), earliest, staged ? { companyId: ctx.companyId } : null, { smart: list.some((t) => t.kind === "smart") });
  if (!inputs) return fail("reads");

  const { data: goalRows, error: gErr } = await db.from("tracker_goals").select("id, tracker_id, direction, target_pct").in("tracker_id", list.map((t) => t.id)).order("id", { ascending: false }).limit(1000);
  if (gErr && !["PGRST205", "42P01"].includes(String(gErr.code))) return fail("goals", gErr.message);
  const goalsBy = new Map<string, Array<{ id: number; direction: string | null; target_pct: number | null }>>();
  for (const g of (gErr ? [] : goalRows ?? []) as Array<{ id: number; tracker_id: string; direction: string | null; target_pct: number | null }>) {
    goalsBy.set(g.tracker_id, [...(goalsBy.get(g.tracker_id) ?? []), g]);
  }

  let teams: Array<{ id: string; name: string; members: Set<string> }> | null = null;
  if (req.nextUrl.searchParams.get("by") === "team") {
    const manager = await salesCoachManagerOrRefusal(req);
    if (manager instanceof NextResponse) return manager;
    let people: Awaited<ReturnType<typeof companyPeople>>;
    try {
      people = await companyPeople(createAdminClient(), ctx.companyId);
    } catch (e) {
      return fail("org chart", e instanceof Error ? e.message : String(e));
    }
    const found = teamsIn(people);
    const visible = await treeFilterRepsChecked(req, found.map((t) => t.id));
    if (visible === null) return fail("tree check");
    const { data: names, error: nErr } = visible.length ? await db.from("profiles").select("id, full_name").in("id", visible) : { data: [], error: null };
    if (nErr) return fail("team names", nErr.message);
    const nameOf = new Map(((names ?? []) as Array<{ id: string; full_name: string | null }>).map((p) => [String(p.id), p.full_name ?? "A manager"]));
    teams = visible
      .map((id) => ({ id, name: `${nameOf.get(id) ?? "A manager"}'s team`, members: teamMembers(id, people) }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }
  // ?by=rep (gap C-ENAB-31 "per-rep initiative adoption grid"): managers only — the same columns, one per person with a
  // call this caller may see in the period (the calls are already the caller's own access), each their own calls only.
  const byRep = req.nextUrl.searchParams.get("by") === "rep";
  if (byRep) {
    const manager = await salesCoachManagerOrRefusal(req);
    if (manager instanceof NextResponse) return manager;
    const ids = [...new Set(inputs.calls.filter((c) => Date.parse(c.startedAt) >= Date.parse(earliest)).map((c) => String(c.repId)))];
    // Every rep with a call (review 2026-12-20: the grid stopped at 200 people without saying so), names in chunks.
    const { data: names, error: nErr } = await fetchAllPagedInResult<{ id: string; full_name: string | null }>(
      ids,
      (chunk, from, to) => db.from("profiles").select("id, full_name").in("id", chunk).order("id").range(from, to),
      { label: "adoption rep names" },
    );
    if (nErr) return fail("rep names", nErr.message);
    const nameOf = new Map((names ?? []).map((p) => [String(p.id), p.full_name ?? "Unnamed teammate"]));
    teams = ids
      .map((id) => ({ id, name: nameOf.get(id) ?? "Unnamed teammate", members: new Set([id]) }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  // RSS Phase 17b/17c (?basis=deals): which deal each counted call belongs to, and each deal's status — through the
  // caller's client, so only calls and deals they may see. A call on no deal isn't part of a deal-based rate.
  let deals: { dealOf: Map<string, string>; statusOf: Map<string, string>; closedAtOf: Map<string, string> } | null = null;
  // C-ENAB-32: each deal's name, amount, close date and stage, so the board can list where a message was said or not.
  const dealInfo: Record<string, { name: string | null; amount: number | null; closeDate: string | null; stage: string | null; status: string }> = {};
  if (req.nextUrl.searchParams.get("basis") === "deals") {
    // Only calls some tracker would count (review 2026-12-01), read in parallel batches of 150, a few at a time.
    const counted = inputs.calls.filter((c) => Date.parse(c.startedAt) >= Date.parse(earliest));
    const sessionIds = [...new Set(counted.map((c) => String(c.sessionId)))];
    const batches = (ids: string[]): string[][] => Array.from({ length: Math.ceil(ids.length / 150) }, (_, i) => ids.slice(i * 150, (i + 1) * 150));
    const inParallel = async <R,>(chunks: string[][], run: (ids: string[]) => PromiseLike<{ data: R[] | null; error: { message: string } | null }>) => {
      const out: R[] = [];
      for (let i = 0; i < chunks.length; i += 4) {
        const res = await Promise.all(chunks.slice(i, i + 4).map(run));
        for (const r of res) {
          if (r.error) throw new Error(r.error.message);
          out.push(...(r.data ?? []));
        }
      }
      return out;
    };
    const dealOf = new Map<string, string>();
    const statusOf = new Map<string, string>();
    const closedAtOf = new Map<string, string>();
    try {
      const links = await inParallel<{ session_id: string; prospect_id: string }>(batches(sessionIds), (ids) => db.from("remote_prospect_calls").select("session_id, prospect_id").in("session_id", ids));
      for (const l of links) dealOf.set(String(l.session_id), String(l.prospect_id));
      const dealIds = [...new Set(dealOf.values())];
      const status = await inParallel<{ id: string; status: string; name: string | null; amount: number | string | null; close_date: string | null; stage_label: string | null }>(batches(dealIds), (ids) => db.from("remote_prospects_current").select("id, status, name, amount, close_date, stage_label").in("id", ids));
      for (const d of status) {
        statusOf.set(String(d.id), String(d.status));
        const amount = d.amount === null || d.amount === undefined ? null : Number(d.amount);
        dealInfo[String(d.id)] = { name: d.name ?? null, amount: Number.isFinite(amount) ? amount : null, closeDate: d.close_date ?? null, stage: d.stage_label ?? null, status: String(d.status) };
      }
      // When each closed deal closed — the database's own answer (rss_deal_signals.closed_at, 0375), caller's access.
      const closedIds = dealIds.filter((id) => statusOf.get(id) === "won" || statusOf.get(id) === "lost");
      const signals = await inParallel<{ prospect_id: string; closed_at: string | null }>(batches(closedIds), (ids) => db.rpc("rss_deal_signals", { p_ids: ids }) as unknown as PromiseLike<{ data: Array<{ prospect_id: string; closed_at: string | null }> | null; error: { message: string } | null }>);
      for (const g of signals) if (g.closed_at) closedAtOf.set(String(g.prospect_id), g.closed_at);
    } catch (e) {
      return fail("deal reads", e instanceof Error ? e.message : String(e));
    }
    deals = { dealOf, statusOf, closedAtOf };
  }

  // A tracker's dates are the company's calendar days (2026-12-06).
  const { timezone: timeZone, workweekStart: weekStart } = await getScheduleSettings(createAdminClient(), ctx.companyId);
  const rows = list.map((t) => {
    const hits = inputs.hitsByTracker.get(t.id) ?? [];
    // Only the calls each tracker listens to (its dates and call types, 2026-11-26; its deal stages, 2026-12-08).
    const scope = { starts_on: t.starts_on ?? null, ends_on: t.ends_on ?? null, channels: t.channels ?? null, stages: t.stages ?? null, timeZone, weekStart, unread: t.kind === "smart" ? unreadFor(inputs.smartUnread, t.id) : null };
    const r = computeAdoption(startOf(t), inputs.calls, hits, scope);
    const goal = currentGoal(goalsBy.get(t.id) ?? []);
    // By team: the same rule over each team's calls only (calls this caller may see).
    const byTeam = teams?.map((tm) => {
      const x = computeAdoption(startOf(t), inputs.calls.filter((c) => tm.members.has(String(c.repId))), hits, scope);
      return { teamId: tm.id, calls: x.calls, said: x.said, rate: x.rate };
    });
    const byDeal = deals ? dealAdoption(startOf(t), inputs.calls, hits, scope, deals.dealOf, deals.statusOf, deals.closedAtOf) : null;
    return { id: t.id, name: t.name, since: startOf(t), calls: r.calls, said: r.said, rate: r.rate, goal, goalStatus: goalStatus(goal, r.rate), ...(byTeam ? { byTeam } : {}), ...(byDeal ? { byDeal } : {}) };
  });
  return NextResponse.json({ days, rows, ...(deals ? { deals: dealInfo } : {}), ...(teams ? { teams: teams.map(({ id, name }) => ({ id, name })), by: byRep ? "rep" : "team" } : {}) });
}
