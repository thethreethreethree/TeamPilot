import { NextRequest, NextResponse, after } from "next/server";
import { z } from "zod";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { rateLimit } from "@/lib/api/rateLimit";
import { readBody } from "@/lib/api/validate";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { requireSalesCoachManager } from "@/lib/api/requireSalesCoachManager";
import { fetchAllPagedResult } from "@/lib/supabase/paginate";
import { REMOTE_CONTEXTS } from "@/lib/coach/sessionContext";
import { objectionSummary, type ObjectionRow, type ReadRow } from "@/lib/coach/remote/objections";
import { readCallObjections } from "@/lib/coach/remote/objectionRead";
import { audioBaseIso } from "@/lib/coach/v5/segmentTiming";

export const maxDuration = 300;

/**
 * /api/coach/remote/objections — the objection tracker (RSS Phase 18, 0421; founder "Macro Mode Off.pdf" p.5).
 *   GET ?days=30|90[&rep=<id>] → { days, calls, callsRead, callsUnusable, types: [{ type, label, calls, raised, handled,
 *        rate, examples }], reps? } — weakest first. Read through the caller's client: a rep their own calls, a manager
 *        their tree (the call's own RLS on the objection rows); `rep` narrows to one person the caller may see.
 *   POST { action: "read_recent" } → managers: reads up to 25 of the last 30 days' calls not read yet, after the reply.
 */
const DAY = 86_400_000;
const CHUNK = 150;
const READ_RECENT = 25;
const Post = z.object({ action: z.literal("read_recent") }).strict();
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type S = { id: string; agent_id: string; started_at: string; audio_started_at: string | null; client_label: string | null };

async function callsInWindow(db: Awaited<ReturnType<typeof createClient>>, since: string, rep: string | null) {
  return fetchAllPagedResult<S>(
    (f, t) => {
      let q = db.from("coaching_sessions").select("id, agent_id, started_at, audio_started_at, client_label").in("context", [...REMOTE_CONTEXTS]).neq("status", "active").gte("started_at", since);
      if (rep) q = q.eq("agent_id", rep);
      return q.order("started_at", { ascending: false }).order("id").range(f, t);
    },
    { label: "objection calls", maxRows: 20_000 },
  );
}

export async function GET(req: NextRequest) {
  const limited = rateLimit(req, { id: "remote-objections-read", windowMs: 60_000, max: 60 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const days = req.nextUrl.searchParams.get("days") === "30" ? 30 : 90;
  const repParam = req.nextUrl.searchParams.get("rep");
  if (repParam && !UUID.test(repParam)) return NextResponse.json({ error: "Unknown rep." }, { status: 400 });
  const db = callerScopedDb(req) ?? (await createClient());
  const fail = (what: string, msg: string) => {
    console.error(`[objections] ${what} read failed company=${ctx.companyId}: ${msg}`);
    return NextResponse.json({ error: "Couldn't load the objection tracker." }, { status: 500 });
  };

  const since = new Date(Date.now() - days * DAY).toISOString();
  const { data: calls, error } = await callsInWindow(db, since, repParam);
  if (error) return fail("calls", error.message);
  const list = calls ?? [];
  const ids = list.map((c) => String(c.id));
  const reads: ReadRow[] = [];
  const objections: ObjectionRow[] = [];
  for (let i = 0; i < ids.length; i += CHUNK) {
    const chunk = ids.slice(i, i + CHUNK);
    const [r, o] = await Promise.all([
      fetchAllPagedResult<ReadRow & { id: number }>((f, t) => db.from("call_objection_reads").select("id, session_id, transcript_version, status").in("session_id", chunk).order("id").range(f, t), { label: "objection reads" }),
      fetchAllPagedResult<ObjectionRow & { id: number }>((f, t) => db.from("call_objections").select("id, session_id, rep_id, transcript_version, category, seq, handled").in("session_id", chunk).order("id").range(f, t), { label: "objections" }),
    ]);
    if (r.error) {
      if (["PGRST205", "42P01"].includes(String((r.error as { code?: string }).code))) return NextResponse.json({ days, available: false });
      return fail("reads", r.error.message);
    }
    if (o.error) return fail("objections", o.error.message);
    reads.push(...(r.data ?? []));
    objections.push(...(o.data ?? []));
  }
  const startedAt = new Map(list.map((c) => [String(c.id), c.started_at]));
  const all = objectionSummary(reads, objections, startedAt);

  // Each example opens its call at the moment it was said: the line's time from the recording's start (?t=, as search and
  // library links do), read through the caller's client for those lines only. A line with no time opens the call.
  const wanted = all.types.flatMap((t) => t.examples);
  const timeOf = new Map<string, number>();
  const bySession = new Map<string, number[]>();
  for (const e of wanted) bySession.set(e.sessionId, [...(bySession.get(e.sessionId) ?? []), e.seq]);
  const callOf = new Map(list.map((c) => [String(c.id), c]));
  for (const [sid, seqs] of bySession) {
    const { data: segs, error: segErr } = await db.from("coaching_transcript_segments_current").select("seq, spoken_at").eq("session_id", sid).in("seq", seqs);
    if (segErr) return fail("lines", segErr.message);
    const c = callOf.get(sid);
    const base = c ? audioBaseIso(c.started_at, c.audio_started_at) : null;
    for (const g of (segs ?? []) as Array<{ seq: number; spoken_at: string | null }>) {
      if (!g.spoken_at || !base) continue;
      const ms = Date.parse(g.spoken_at) - Date.parse(base);
      if (Number.isFinite(ms) && ms >= 0) timeOf.set(`${sid}|${g.seq}`, Math.floor(ms / 1000));
    }
  }
  const types = all.types.map((t) => ({
    ...t,
    examples: t.examples.map((e) => ({ ...e, t: timeOf.get(`${e.sessionId}|${e.seq}`) ?? null, label: callOf.get(e.sessionId)?.client_label ?? null })),
  }));

  // Per rep (managers, a team view): each person's raised and handled, so a manager sees who an objection trips up.
  let reps: Array<{ repId: string; name: string; raised: number; handled: number; rate: number | null; weakest: string | null }> | undefined;
  const repIds = [...new Set(list.map((c) => String(c.agent_id)))];
  if (!repParam && repIds.length > 1) {
    const { data: people, error: pErr } = await db.from("profiles").select("id, full_name").in("id", repIds.slice(0, 500));
    if (pErr) return fail("names", pErr.message);
    const nameOf = new Map(((people ?? []) as Array<{ id: string; full_name: string | null }>).map((p) => [String(p.id), p.full_name ?? "A teammate"]));
    const repOf = new Map(list.map((c) => [String(c.id), String(c.agent_id)]));
    reps = repIds
      .map((id) => {
        const mine = objectionSummary(reads.filter((r) => repOf.get(r.session_id) === id), objections.filter((o) => repOf.get(o.session_id) === id), startedAt);
        const raised = mine.types.reduce((n, t) => n + t.raised, 0);
        const handled = mine.types.reduce((n, t) => n + t.handled, 0);
        return { repId: id, name: nameOf.get(id) ?? "A teammate", raised, handled, rate: raised ? handled / raised : null, weakest: mine.types.find((t) => t.raised >= 2)?.label ?? null };
      })
      .filter((r) => r.raised > 0)
      .sort((a, b) => (a.rate ?? 1) - (b.rate ?? 1) || b.raised - a.raised);
  }
  return NextResponse.json({ days, available: true, calls: list.length, callsRead: all.callsRead, callsUnusable: all.callsUnusable, types, ...(reps ? { reps } : {}) });
}

export async function POST(req: NextRequest) {
  const limited = rateLimit(req, { id: "remote-objections-read-recent", windowMs: 60_000, max: 3 });
  if (limited) return limited;
  const mgr = await requireSalesCoachManager(req);
  if (!mgr) return NextResponse.json({ error: "Managers only." }, { status: 403 });
  const body = await readBody(req, Post);
  if (body instanceof NextResponse) return body;
  const db = callerScopedDb(req) ?? (await createClient());
  const { data: calls, error } = await callsInWindow(db, new Date(Date.now() - 30 * DAY).toISOString(), null);
  if (error) {
    console.error(`[objections] calls read failed company=${mgr.companyId}: ${error.message}`);
    return NextResponse.json({ error: "Couldn't find recent calls." }, { status: 500 });
  }
  const ids = (calls ?? []).map((c) => String(c.id));
  const readSet = new Set<string>();
  for (let i = 0; i < ids.length; i += CHUNK) {
    const { data, error: rErr } = await fetchAllPagedResult<{ id: number; session_id: string }>(
      (f, t) => db.from("call_objection_reads").select("id, session_id").in("session_id", ids.slice(i, i + CHUNK)).order("id").range(f, t),
      { label: "objection reads" },
    );
    if (rErr) {
      console.error(`[objections] reads read failed company=${mgr.companyId}: ${rErr.message}`);
      return NextResponse.json({ error: "Couldn't find recent calls." }, { status: 500 });
    }
    for (const r of data ?? []) readSet.add(String(r.session_id));
  }
  // Newest first, not read yet, at most READ_RECENT — each one AI read, after the reply.
  const todo = ids.filter((id) => !readSet.has(id)).slice(0, READ_RECENT);
  after(async () => {
    for (const id of todo) await readCallObjections(id);
  });
  return NextResponse.json({ queued: todo.length, remaining: Math.max(0, ids.filter((id) => !readSet.has(id)).length - todo.length) });
}
