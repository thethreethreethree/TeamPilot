import { NextRequest, NextResponse, after } from "next/server";
import { z } from "zod";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { rateLimit } from "@/lib/api/rateLimit";
import { readBody } from "@/lib/api/validate";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { requireSalesCoachManager } from "@/lib/api/requireSalesCoachManager";
import { fetchAllPagedInResult, fetchAllPagedResult } from "@/lib/supabase/paginate";
import { REMOTE_CONTEXTS } from "@/lib/coach/sessionContext";
import { NON_SALES_KINDS } from "@/lib/coach/v5/nonSalesSubjects";
import { objectionSummary, type ObjectionRow, type ReadRow } from "@/lib/coach/remote/objections";
import { readCallObjections } from "@/lib/coach/remote/objectionRead";
import { audioBaseIso } from "@/lib/coach/v5/segmentTiming";
import { claimRunPastAnswer } from "@/lib/api/claimRunPastAnswer";
import { objectionsRecentRunKey } from "@/lib/coach/remote/macroRunKeys";

export const maxDuration = 300;

/**
 * /api/coach/remote/objections — the objection tracker (RSS Phase 18, 0421; founder "Macro Mode Off.pdf" p.5).
 *   GET ?days=30|90[&rep=<id>] → { days, calls, callsRead, callsUnusable, types: [{ type, label, calls, raised, handled,
 *        rate, examples }], reps? } — weakest first. Read through the caller's client: a rep their own calls, a manager
 *        their tree (the call's own RLS on the objection rows); `rep` narrows to one person the caller may see.
 *   POST { action: "read_recent" } → managers: reads up to 10 of the last 30 days' calls not read yet, after the reply (10 AI reads fit the run's 300 s; press again for more).
 */
const DAY = 86_400_000;
const CHUNK = 150;
/** Calls a run in this server is reading now, so a second click doesn't read (and pay for) them twice. */
const IN_FLIGHT = new Set<string>();
const READ_RECENT = 10; // each read can take 10-20 s; 10 fit maxDuration (300 s) with room
const Post = z.object({ action: z.literal("read_recent") }).strict();
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type S = { id: string; agent_id: string; started_at: string; audio_started_at: string | null; client_label: string | null };

async function callsInWindow(db: Awaited<ReturnType<typeof createClient>>, since: string, rep: string | null) {
  return fetchAllPagedResult<S>(
    (f, t) => {
      // Sales calls only (review 2026-12-01): meetings and huddles are never read for objections.
      let q = db.from("coaching_sessions").select("id, agent_id, started_at, audio_started_at, client_label").in("context", [...REMOTE_CONTEXTS]).neq("status", "active").not("session_kind", "in", `(${NON_SALES_KINDS.join(",")})`).gte("started_at", since);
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
  // The customer's own words (Coaching mode edits PDF, 2026-12-20) come from the same lines: each example and each `said`.
  const wanted = all.types.flatMap((t) => [...t.examples, ...t.said]);
  const timeOf = new Map<string, number>();
  const textOf = new Map<string, string>();
  const bySession = new Map<string, number[]>();
  for (const e of wanted) bySession.set(e.sessionId, [...(bySession.get(e.sessionId) ?? []), e.seq]);
  const callOf = new Map(list.map((c) => [String(c.id), c]));
  // One read for every example (≤ 8 types × 5): their calls and lines, then the exact (call, line) pairs kept.
  if (bySession.size) {
    const want = new Set(wanted.map((e) => `${e.sessionId}|${e.seq}`));
    // One read per call for that call's own lines, ten at a time (2026-12-20). The single read before crossed every call
    // with every line number under a 1,000-row cap; line numbers repeat across calls, so 40 calls x 40 lines could cut
    // off the lines it wanted. A call's own list is at most 8 types x 13 lines.
    type Seg = { session_id: string; seq: number; spoken_at: string | null; text: string | null };
    const segs: Seg[] = [];
    const calls = [...bySession];
    for (let i = 0; i < calls.length; i += 10) {
      const got = await Promise.all(
        calls.slice(i, i + 10).map(([sid, seqList]) =>
          db.from("coaching_transcript_segments_current").select("session_id, seq, spoken_at, text").eq("session_id", sid).in("seq", [...new Set(seqList)]).order("seq").limit(200),
        ),
      );
      for (const g of got) {
        if (g.error) return fail("lines", g.error.message);
        segs.push(...((g.data ?? []) as Seg[]));
      }
    }
    for (const g of segs) {
      const key = `${g.session_id}|${g.seq}`;
      if (!want.has(key)) continue;
      const words = (g.text ?? "").replace(/\s+/g, " ").trim();
      if (words) textOf.set(key, words.length > 300 ? `${words.slice(0, 299)}…` : words);
      const c = callOf.get(String(g.session_id));
      const base = c ? audioBaseIso(c.started_at, c.audio_started_at) : null;
      if (!g.spoken_at || !base) continue;
      const ms = Date.parse(g.spoken_at) - Date.parse(base);
      if (Number.isFinite(ms) && ms >= 0) timeOf.set(key, Math.floor(ms / 1000));
    }
  }
  const types = all.types.map((t) => ({
    ...t,
    examples: t.examples.map((e) => ({ ...e, t: timeOf.get(`${e.sessionId}|${e.seq}`) ?? null, label: callOf.get(e.sessionId)?.client_label ?? null })),
    said: t.said.map((e) => ({ ...e, t: timeOf.get(`${e.sessionId}|${e.seq}`) ?? null, label: callOf.get(e.sessionId)?.client_label ?? null, text: textOf.get(`${e.sessionId}|${e.seq}`) ?? null })),
  }));

  // Per rep (managers, a team view): each person's raised and handled, so a manager sees who an objection trips up.
  let reps: Array<{ repId: string; name: string; raised: number; handled: number; rate: number | null; weakest: string | null }> | undefined;
  const repIds = [...new Set(list.map((c) => String(c.agent_id)))];
  if (!repParam && repIds.length > 1) {
    // Every rep's name, in chunks (review 2026-12-20): one .in() of up to 500 ids failed past ~390, so a large tree's
    // whole tracker answered 500.
    const { data: people, error: pErr } = await fetchAllPagedInResult<{ id: string; full_name: string | null }>(
      repIds,
      (chunk, f, t) => db.from("profiles").select("id, full_name").in("id", chunk).order("id").range(f, t),
      { label: "objection rep names" },
    );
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
  // Newest first, not read yet, and not already being read by a run in this server (two clicks, two managers). Calls
  // with nothing to read yet (no transcript) cost nothing and are passed over, so the run walks on until READ_RECENT AI
  // reads have been made or the unread calls run out (review 2026-12-01: it used to stall on the same calls).
  // Only calls with a transcript can be read (review 2026-12-20): a call whose transcript never arrived wrote no read
  // row, stayed "unread" for good, and every click said "Reading 3 recent calls now" while nothing was read.
  const notRead = ids.filter((id) => !readSet.has(id));
  const readable = new Set<string>();
  for (let i = 0; i < notRead.length; i += CHUNK) {
    const { data, error: tErr } = await db.rpc("rss_calls_with_transcript", { p_ids: notRead.slice(i, i + CHUNK) });
    if (tErr) {
      console.error(`[objections] transcript check failed company=${mgr.companyId}: ${tErr.message}`);
      return NextResponse.json({ error: "Couldn't find recent calls." }, { status: 500 });
    }
    for (const x of (data ?? []) as Array<string | { rss_calls_with_transcript?: string }>) readable.add(typeof x === "string" ? x : String(x.rss_calls_with_transcript ?? ""));
  }
  // One Read recent calls per company at a time, on any server (sweep 2026-12-26): IN_FLIGHT is this server's alone, so a
  // second press that reached another server read (and paid for) the same calls again. The claim is held until the reads
  // after the answer have settled; a press meanwhile is told the run is still going.
  const held = await claimRunPastAnswer({ key: objectionsRecentRunKey(mgr.companyId), companyId: mgr.companyId, maxDurationSeconds: maxDuration, label: "objections" });
  if (held instanceof NextResponse) return held;
  const unread = notRead.filter((id) => readable.has(id) && !IN_FLIGHT.has(id));
  const candidates = unread.slice(0, READ_RECENT * 6);
  for (const id of candidates) IN_FLIGHT.add(id);
  after(async () => {
    let paid = 0;
    try {
      for (const id of candidates) {
        if (paid >= READ_RECENT) break;
        await readCallObjections(id, undefined, { onAiRead: () => void (paid += 1) });
      }
    } finally {
      for (const id of candidates) IN_FLIGHT.delete(id);
      await held.release();
    }
  });
  // `reading`: calls a run in this server is still reading — so a second click says so, not "all read" (review 2026-12-01).
  const reading = notRead.filter((id) => readable.has(id) && IN_FLIGHT.has(id) && !candidates.includes(id)).length;
  return NextResponse.json({ queued: Math.min(READ_RECENT, candidates.length), remaining: Math.max(0, unread.length - READ_RECENT), reading });
}
