import { getScheduleSettings } from "@/lib/schedule/settings";
import { NextRequest, NextResponse } from "next/server";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { computeAdoption, currentGoal, goalStatus } from "@/lib/coach/remote/adoption";
import { trackerListensSince } from "@/lib/coach/remote/trackers";
import { readAdoptionInputs } from "@/lib/coach/remote/adoptionRead";
import { requireSalesCoachManager, salesCoachManagerOrRefusal } from "@/lib/api/requireSalesCoachManager";
import { createAdminClient } from "@/lib/supabase/admin";
import { readJsonObject } from "@/lib/api/readJsonObject";
import { fetchAllPagedInResult } from "@/lib/supabase/paginate";
import { unreadFor } from "@/lib/coach/remote/smartScans";

/**
 * GET /api/coach/remote/trackers/:id/adoption?days=30|90 — how often the team says a tracked message (2026-11-23,
 * adoption.ts). Everything is read through the CALLER's client: a manager sees the reps their tree shows, a rep sees
 * only their own calls (the stats and hits tables' RLS, 0276/0277). Any failed read is a 500 — an adoption rate built
 * on a partial read would misstate how a message is landing.
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const limited = rateLimit(req, { id: "tracker-adoption", windowMs: 60_000, max: 30 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const { id } = await params;
  if (!UUID.test(id)) return NextResponse.json({ error: "Tracker not found." }, { status: 404 });
  const days = req.nextUrl.searchParams.get("days") === "30" ? 30 : 90;
  const db = callerScopedDb(req) ?? (await createClient());
  const fail = (what: string, msg?: string) => {
    console.error(`[tracker-adoption] ${what} failed tracker=${id}: ${msg ?? ""}`);
    return NextResponse.json({ error: "Couldn't work out adoption for this tracker." }, { status: 500 });
  };

  const { data: tracker, error: tErr } = await db.from("keyword_trackers").select("id, name, created_at, live_at, deactivated_at, starts_on, ends_on, channels, stages, kind").eq("id", id).maybeSingle();
  if (tErr) return fail("tracker", tErr.message);
  if (!tracker) return NextResponse.json({ error: "Tracker not found." }, { status: 404 });
  // From when it went live (0562): a draft's days were never listened to.
  const listensSince = trackerListensSince({ created_at: String(tracker.created_at), live_at: (tracker.live_at as string | null) ?? null });
  const since = new Date(Math.max(Date.parse(listensSince), Date.now() - days * 86_400_000)).toISOString();

  // The shared reads (adoptionRead.ts): the same counting as the board of all trackers.
  const stages = (tracker.stages as string[] | null) ?? null;
  // A staged tracker (0420) counts only calls at its stages, so the calls carry their deal's stage (2026-12-08).
  // A smart tracker (0329) leaves out the calls its AI read failed on or didn't run on (0561).
  const smart = tracker.kind === "smart";
  // Calls before it was switched off only (review round 76): a later call it can never hear isn't read, so it isn't
  // counted as awaiting analysis either.
  const inputs = await readAdoptionInputs(db, [id], since, stages && stages.length ? { companyId: ctx.companyId } : null, { smart, until: (tracker.deactivated_at as string | null) ?? null });
  if (!inputs) return fail("reads");
  const calls = inputs.calls;
  const hits = inputs.hitsByTracker.get(id) ?? [];
  // Only the calls this tracker listens to (its dates and call types, 2026-11-26).
  // A tracker's dates are the company's calendar days (2026-12-06).
  // Always the company zone: the adoption weeks are its calendar weeks too, not only a dated tracker (2026-12-13).
  const { timezone: timeZone, workweekStart: weekStart } = await getScheduleSettings(createAdminClient(), ctx.companyId);
  const scope = { starts_on: (tracker.starts_on as string | null) ?? null, ends_on: (tracker.ends_on as string | null) ?? null, channels: (tracker.channels as string[] | null) ?? null, stages, timeZone, weekStart, unread: smart ? unreadFor(inputs.smartUnread, id) : null, until: (tracker.deactivated_at as string | null) ?? null /* 0621: calls after it was switched off aren't counted */ };
  const result = computeAdoption(listensSince, calls, hits, scope);

  // The goal (0318), if a manager set one. A missing table (0318 not applied) is no goal; any other failure is a 500.
  const { data: goalRows, error: gErr } = await db.from("tracker_goals").select("id, direction, target_pct").eq("tracker_id", id).order("id", { ascending: false }).limit(1);
  if (gErr && !["PGRST205", "42P01"].includes(String(gErr.code))) return fail("goal", gErr.message);
  const goal = gErr ? null : currentGoal((goalRows ?? []) as Array<{ id: number; direction: string | null; target_pct: number | null }>);

  const repIds = result.reps.map((r) => r.repId);
  // 100 ids a request (2026-12-16); a failed read is logged, and the reps keep the fallback name.
  const { data: people, error: peopleErr } = await fetchAllPagedInResult<{ id: string; full_name: string | null }>(repIds, (k, f, t) => db.from("profiles").select("id, full_name").in("id", k).order("id").range(f, t), { label: "tracker adoption names" });
  if (peopleErr) console.error(`[tracker-adoption] names read failed tracker=${id}: ${peopleErr.message}`);
  const nameOf = new Map(((people ?? []) as Array<{ id: string; full_name: string | null }>).map((p) => [p.id, p.full_name]));
  return NextResponse.json({
    tracker: { id: tracker.id, name: tracker.name, createdAt: tracker.created_at },
    days,
    since,
    ...result,
    reps: result.reps.map((r) => ({ ...r, name: nameOf.get(r.repId) ?? "Unnamed teammate" })).sort((a, b) => a.name.localeCompare(b.name)),
    awaitingAnalysis: inputs.sessionsInWindow - calls.length,
    goal,
    goalStatus: goalStatus(goal, result.rate),
    canSetGoal: !!(await requireSalesCoachManager(req)),
  });
}

/**
 * PUT { direction: "at_least" | "at_most", targetPct: 0-100 } or { clear: true } — a manager sets or clears the
 * message's goal (0318). Appends a row (§3.1); the tracker must be this company's.
 */
export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const limited = rateLimit(req, { id: "tracker-goal-write", windowMs: 60_000, max: 20 });
  if (limited) return limited;
  const mgr = await salesCoachManagerOrRefusal(req);
  if (mgr instanceof NextResponse) return mgr;
  const { id } = await params;
  if (!UUID.test(id)) return NextResponse.json({ error: "Tracker not found." }, { status: 404 });
  let b: { direction?: unknown; targetPct?: unknown; clear?: unknown };
  try {
    b = await readJsonObject(req);
  } catch {
    return NextResponse.json({ error: "Expected a JSON body." }, { status: 400 });
  }
  const clear = b.clear === true;
  const direction = b.direction === "at_least" || b.direction === "at_most" ? b.direction : null;
  const target = Number(b.targetPct);
  if (!clear && (!direction || !Number.isInteger(target) || target < 0 || target > 100)) {
    return NextResponse.json({ error: "Choose 'at least' or 'at most' and a whole percentage from 0 to 100." }, { status: 400 });
  }
  const admin = createAdminClient();
  const { data: t, error: tErr } = await admin.from("keyword_trackers").select("id").eq("company_id", mgr.companyId).eq("id", id).maybeSingle();
  if (tErr) {
    console.error(`[tracker-goal] tracker read failed: ${tErr.message}`);
    return NextResponse.json({ error: "Couldn't save the goal." }, { status: 500 });
  }
  if (!t) return NextResponse.json({ error: "Tracker not found." }, { status: 404 });
  const { error } = await admin
    .from("tracker_goals")
    .insert({ company_id: mgr.companyId, tracker_id: id, direction: clear ? null : direction, target_pct: clear ? null : target, set_by: mgr.userId });
  if (error) {
    if (["PGRST205", "42P01"].includes(String(error.code))) return NextResponse.json({ error: "Goals are not available on this account yet." }, { status: 503 });
    console.error(`[tracker-goal] write failed: ${error.message}`);
    return NextResponse.json({ error: "Couldn't save the goal." }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
