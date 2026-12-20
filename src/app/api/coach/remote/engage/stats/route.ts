import { NextRequest, NextResponse } from "next/server";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { fetchAllPaged, fetchAllPagedIn } from "@/lib/supabase/paginate";
import { engageStats, type EnrolAction, type Step } from "@/lib/coach/remote/engage/flows";
import { bestTimes } from "@/lib/coach/remote/engage/bestTime";
import { createAdminClient } from "@/lib/supabase/admin";
import { getScheduleSettings } from "@/lib/schedule/settings";

/**
 * GET /api/coach/remote/engage/stats?days=30|90 — Engage analytics (plan E2; Gong F26.7–F26.9), per flow and per rep:
 * people in the window (enrolled in it or active in it), steps done, emails, calls, connect rate, meetings booked, replies, opt-outs — over the activities the
 * caller can see (0377's RLS: their own deals, a manager's tree), in the window. A failed read is a 500.
 * bestTimes (C-ENG-21): when those calls connected, by day and time in the company's zone (bestTime.ts).
 */
export async function GET(req: NextRequest) {
  const limited = rateLimit(req, { id: "engage-stats", windowMs: 60_000, max: 60 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const days = req.nextUrl.searchParams.get("days") === "90" ? 90 : 30;
  const since = new Date(Date.now() - days * 86_400_000).toISOString();
  const db = callerScopedDb(req) ?? (await createClient());
  try {
    const acts = await fetchAllPaged<{ id: number; enrolment_id: string; step_index: number; action: EnrolAction; outcome: string | null; created_at: string }>(
      (from, to) => db.from("engage_activities").select("id, enrolment_id, step_index, action, outcome, created_at").gte("created_at", since).order("id").range(from, to),
      { label: "activities", maxRows: 200_000 },
    );
    // Only the window's enrolments (review 2026-12-20): those made in it, and older ones with activity in it. Reading every
    // enrolment ever made stopped the page with a 500 once a company passed 50,000.
    type En = { id: string; flow_id: string; rep_id: string; created_at: string };
    const fresh = await fetchAllPaged<En>((from, to) => db.from("engage_enrolments").select("id, flow_id, rep_id, created_at").gte("created_at", since).order("id").range(from, to), { label: "enrolments", maxRows: 200_000 });
    const have = new Set(fresh.map((e) => e.id));
    const older = [...new Set(acts.map((a) => a.enrolment_id))].filter((id) => !have.has(id));
    const enrolments = fresh.concat(
      await fetchAllPagedIn<En>(older, (chunk, from, to) => db.from("engage_enrolments").select("id, flow_id, rep_id, created_at").in("id", chunk).order("id").range(from, to), { label: "active enrolments", chunkSize: 150 }),
    );
    const flowIds = [...new Set(enrolments.map((e) => e.flow_id))];
    const steps = new Map<string, Step[]>();
    const names = new Map<string, string>();
    for (let i = 0; i < flowIds.length; i += 150) {
      const { data, error } = await db.from("engage_flows").select("id, name, steps").in("id", flowIds.slice(i, i + 150));
      if (error) throw new Error(error.message);
      for (const f of (data ?? []) as Array<{ id: string; name: string; steps: Step[] }>) {
        steps.set(f.id, f.steps);
        names.set(f.id, f.name);
      }
    }
    const en = new Map(enrolments.map((e) => [e.id, e]));
    const rows = acts.flatMap((a) => {
      const e = en.get(a.enrolment_id);
      if (!e) return [];
      return [{ enrolmentId: a.enrolment_id, flowId: e.flow_id, repId: e.rep_id, stepKind: steps.get(e.flow_id)?.[a.step_index]?.kind ?? null, action: a.action, outcome: a.outcome }];
    });
    // People in the window (review 2026-12-14): enrolled in it, or with activity in it. Counting every enrolment ever
    // left "People" unchanged when the 30/90-day toggle moved every other column.
    const activeIds = new Set(acts.map((a) => a.enrolment_id));
    const list = enrolments
      .filter((e) => e.created_at >= since || activeIds.has(e.id))
      .map((e) => ({ id: e.id, flowId: e.flow_id, repId: e.rep_id }));
    // Only calls the caller can see, with an outcome logged (a call step); the zone is the company's schedule zone.
    const zone = (await getScheduleSettings(createAdminClient(), ctx.companyId)).timezone;
    const logged = acts.flatMap((a) => {
      const e = en.get(a.enrolment_id);
      return e && a.outcome && steps.get(e.flow_id)?.[a.step_index]?.kind === "call" ? [{ at: a.created_at, outcome: a.outcome }] : [];
    });
    return NextResponse.json({
      days,
      byFlow: engageStats(rows, list, "flow").map((r) => ({ ...r, name: names.get(r.key) ?? "A flow" })),
      byRep: engageStats(rows, list, "rep"),
      viewerId: ctx.userId,
      bestTimes: { ...bestTimes(logged, zone), timeZone: zone },
    });
  } catch (e) {
    console.error(`[engage-stats] read failed company=${ctx.companyId}: ${e instanceof Error ? e.message : String(e)}`);
    return NextResponse.json({ error: "Couldn't load Engage analytics." }, { status: 500 });
  }
}
