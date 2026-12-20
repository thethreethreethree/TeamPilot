import { NextRequest, NextResponse } from "next/server";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { rateLimit } from "@/lib/api/rateLimit";
import { requireSalesCoachManager } from "@/lib/api/requireSalesCoachManager";
import { treeAllowsRepChecked } from "@/lib/api/treeAccess";
import { teamFromRequest } from "@/lib/coach/remote/teamScope";
import { fetchAllPagedInResult, fetchAllPagedResult } from "@/lib/supabase/paginate";
import { skippedCalls, type FailureRow, type SessionRow } from "@/lib/coach/remote/skippedCalls";

/**
 * GET /api/coach/remote/skipped-calls?days=7|30|90[&team=] — the phone and video calls that weren't processed, and why
 * (RSS Phase 15a; Gong F5.9). Managers only.
 *   → { days, calls: [{ sessionId, repId, repName, startedAt, label, reason, kind }], byReason: [{ reason, kind, count }] }
 *
 * Read through the caller's own client: session_failures' policy is the call's own (0275), and the calls are read the
 * same way, so a call outside their reporting tree, or hidden by a company phrase, never appears. A call that was
 * scored after it failed (a retry worked) is left out by the one stage rule (remoteStage, via skippedCalls) — whether
 * a score exists is read with the service role for those visible calls only, since score visibility can hide one.
 */
const DAY = 86_400_000;
const PERIODS = new Set([7, 30, 90]);
const CHUNK = 150;

export async function GET(req: NextRequest) {
  const limited = rateLimit(req, { id: "remote-skipped-calls", windowMs: 60_000, max: 30 });
  if (limited) return limited;
  const mgr = await requireSalesCoachManager(req);
  if (!mgr) return NextResponse.json({ error: "Managers only." }, { status: 403 });
  const days = Number(new URL(req.url).searchParams.get("days") ?? 30);
  if (!PERIODS.has(days)) return NextResponse.json({ error: "Period must be 7, 30 or 90 days." }, { status: 400 });
  const scope = await teamFromRequest(req, createAdminClient, mgr.companyId, (id) => (id === mgr.userId ? Promise.resolve(true) : treeAllowsRepChecked(req, id)));
  if (!scope.ok) return NextResponse.json({ error: scope.error }, { status: scope.status });
  const db = callerScopedDb(req) ?? (await createClient());
  const since = new Date(Date.now() - days * DAY).toISOString();
  const fail = (what: string, msg: string) => {
    console.error(`[skipped-calls] ${what} read failed company=${mgr.companyId}: ${msg}`);
    return NextResponse.json({ error: "Couldn't load the calls that weren't processed." }, { status: 500 });
  };

  const { data: failures, error: fErr } = await fetchAllPagedResult<FailureRow>(
    (f, t) => db.from("session_failures").select("id, session_id, reason_code, created_at").gte("created_at", since).order("id").range(f, t),
    { label: "session failures" },
  );
  if (fErr) {
    if (["PGRST205", "42P01"].includes(String((fErr as { code?: string }).code))) return NextResponse.json({ days, calls: [], byReason: [] });
    return fail("failures", fErr.message);
  }
  const ids = [...new Set((failures ?? []).map((f) => String(f.session_id)))];
  const sessions: SessionRow[] = [];
  const scored = new Set<string>();
  // Session id -> when its coaching was last stored.
  const coached = new Map<string, string>();
  for (let i = 0; i < ids.length; i += CHUNK) {
    const chunk = ids.slice(i, i + CHUNK);
    const s = await fetchAllPagedResult<SessionRow>((f, t) => db.from("coaching_sessions").select("id, agent_id, started_at, client_label, status, rubric_scored").in("id", chunk).order("id").range(f, t), { label: "skipped sessions" });
    if (s.error) return fail("sessions", s.error.message);
    sessions.push(...(s.data ?? []));
    // Whether each call was scored — only whether a score EXISTS (review 2026-11-30): through the manager's client,
    // score visibility (0401/0402) can hide a score that exists, and the call would read as still failed. So existence
    // is read with the service role, pinned to the company and limited to the calls the manager could already open;
    // no score content leaves.
    const visible = (s.data ?? []).map((r) => String(r.id));
    if (visible.length) {
      const p = await fetchAllPagedResult<{ id: string; session_id: string }>(
        (f, t) => createAdminClient().from("pitch_scores").select("id, session_id").eq("company_id", mgr.companyId).in("session_id", visible).order("id").range(f, t),
        { label: "skipped scores" },
      );
      if (p.error) return fail("scores", p.error.message);
      for (const r of p.data ?? []) scored.add(String(r.session_id));
    }
    // A no-rubric call is never scored; its stored coaching (the Dissect event) is what shows a retry got through. Read
    // the same way, for the calls the manager's own read returned only, and only whether the event exists.
    const noRubric = (s.data ?? []).filter((r) => r.rubric_scored === false).map((r) => `sales_session:${String(r.id)}`);
    if (noRubric.length) {
      const ev = await fetchAllPagedInResult<{ id: string; subject: string; created_at: string }>(
        noRubric,
        (chunk, f, t) => createAdminClient().from("events").select("id, subject, created_at").eq("company_id", mgr.companyId).eq("kind", "coach.dissect_generated").in("subject", chunk).order("id").range(f, t),
        { label: "skipped coaching" },
      );
      if (ev.error) return fail("coaching", ev.error.message);
      for (const r of ev.data ?? []) {
        const sid = String(r.subject).slice("sales_session:".length);
        const at = String(r.created_at);
        if (!coached.has(sid) || at > coached.get(sid)!) coached.set(sid, at);
      }
    }
  }
  const inTeam = (id: string) => !scope.members || scope.members.has(id);
  const report = skippedCalls(failures ?? [], sessions.filter((s) => inTeam(String(s.agent_id))), scored, coached);
  const reps = [...new Set(report.calls.map((c) => c.repId))];
  const names = new Map<string, string>();
  for (let i = 0; i < reps.length; i += CHUNK) {
    const { data, error } = await db.from("profiles").select("id, full_name").in("id", reps.slice(i, i + CHUNK));
    if (error) return fail("names", error.message);
    for (const p of (data ?? []) as Array<{ id: string; full_name: string | null }>) names.set(String(p.id), p.full_name ?? "Unnamed teammate");
  }
  return NextResponse.json({
    days,
    calls: report.calls.slice(0, 500).map((c) => ({ sessionId: c.sessionId, repId: c.repId, repName: names.get(c.repId) ?? "A teammate", startedAt: c.startedAt, label: c.label, reason: c.reason, kind: c.kind })),
    total: report.calls.length,
    byReason: report.byReason.map((r) => ({ reason: r.reason, kind: r.kind, count: r.count })),
  });
}
