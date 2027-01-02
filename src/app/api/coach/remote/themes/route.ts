import { NextRequest, NextResponse, after } from "next/server";
import { z } from "zod";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { rateLimit } from "@/lib/api/rateLimit";
import { readBody } from "@/lib/api/validate";
import { salesCoachManagerOrRefusal } from "@/lib/api/requireSalesCoachManager";
import { fetchAllPagedResult } from "@/lib/supabase/paginate";
import { currentTranscriptVersions } from "@/lib/coach/remote/currentBriefs";
import { REMOTE_CONTEXTS } from "@/lib/coach/sessionContext";
import { NON_SALES_KINDS } from "@/lib/coach/v5/nonSalesSubjects";
import { themeSpotterCoach } from "@/lib/claude";
import { CONVERSATION_IS_DATA } from "@/lib/care/toolPrompts";
import { MAX_CALLS, MAX_LINES_PER_CALL, THEME_SYSTEM, parseThemes, themePrompt, type CallLines, type Theme } from "@/lib/coach/remote/themeSpotter";
import { isCallErasedRefusal } from "@/lib/coach/erasedRefusal";

export const maxDuration = 300;

/**
 * /api/coach/remote/themes — Theme Spotter (RSS Phase 19b, 0424; Gong F14.1, F14.2, F14.5). Managers only.
 *   GET            → { analyses: [{ id, question, days, trackerId, mine, calls, status, createdAt }] } — the company's, newest first.
 *   GET ?id=<uuid> → { analysis, themes } with each supporting line read back LIVE through the caller's client: a line
 *                    from a call the viewer can't open (tree, hidden, private) or an erased one is left out (F14.5).
 *   POST { question, days: 30|90, trackerId? } → reads the customers' side of up to 60 of the most recent sales calls the
 *                    manager can open (only those where the tracker fired, if one is given — F14.2), records the analysis,
 *                    and runs the AI read after the reply. 202 { id }. A monthly cap per company keeps the cost bounded.
 */
const DAY = 86_400_000;
const MONTHLY_CAP = 20;
/** A run with no result this long after it started didn't finish (the read died, or a call it read was erased). */
const STALE_MS = 10 * 60_000;
/** The whole prompt stays under this many characters, so a long window can't overflow the model or be cut short. */
const PROMPT_BUDGET = 120_000;
const statusFor = (result: string | undefined, createdAt: string): string =>
  result ?? (Date.now() - Date.parse(createdAt) > STALE_MS ? "failed" : "running");
const SCAN_CAP = 150;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const Post = z.object({ question: z.string().trim().min(3).max(300), days: z.union([z.literal(30), z.literal(90)]), trackerId: z.string().uuid().nullable().optional() }).strict();
type Db = Awaited<ReturnType<typeof createClient>>;

export async function GET(req: NextRequest) {
  const limited = rateLimit(req, { id: "remote-themes-read", windowMs: 60_000, max: 60 });
  if (limited) return limited;
  const mgr = await salesCoachManagerOrRefusal(req);
  if (mgr instanceof NextResponse) return mgr;
  const db = callerScopedDb(req) ?? (await createClient());
  const fail = (what: string, msg: string) => {
    console.error(`[themes] ${what} read failed company=${mgr.companyId}: ${msg}`);
    return NextResponse.json({ error: "Couldn't load Theme Spotter." }, { status: 500 });
  };
  const id = req.nextUrl.searchParams.get("id");
  if (id === null) {
    const { data, error } = await db.from("theme_analyses").select("id, question, days, tracker_id, created_by, call_ids, created_at").order("created_at", { ascending: false }).limit(30);
    if (error) {
      if (["PGRST205", "42P01"].includes(String(error.code))) return NextResponse.json({ available: false, analyses: [] });
      return fail("analyses", error.message);
    }
    const rows = (data ?? []) as Array<{ id: string; question: string; days: number; tracker_id: string | null; created_by: string | null; call_ids: string[]; created_at: string }>;
    const ids = rows.map((r) => r.id);
    const { data: res, error: rErr } = ids.length ? await db.from("theme_analysis_results").select("analysis_id, status").in("analysis_id", ids) : { data: [], error: null };
    if (rErr) return fail("results", rErr.message);
    const statusOf = new Map(((res ?? []) as Array<{ analysis_id: string; status: string }>).map((r) => [String(r.analysis_id), r.status]));
    return NextResponse.json({
      available: true,
      remaining: await remainingThisMonth(db, mgr.companyId),
      // `trackerId` and `mine` let a start with no answer be matched to the analysis it made, and only one this manager made
      // with the same tracker, never a colleague's same question (review round 41).
      analyses: rows.map((r) => ({ id: r.id, question: r.question, days: r.days, trackerId: r.tracker_id ?? null, mine: r.created_by === mgr.userId, calls: r.call_ids.length, status: statusFor(statusOf.get(r.id), r.created_at), createdAt: r.created_at })),
    });
  }
  if (!UUID.test(id)) return NextResponse.json({ error: "Unknown analysis." }, { status: 400 });
  const { data: a, error: aErr } = await db.from("theme_analyses").select("id, question, days, call_ids, created_at").eq("id", id).maybeSingle();
  if (aErr) return fail("analysis", aErr.message);
  if (!a) return NextResponse.json({ error: "Not found." }, { status: 404 });
  const { data: r, error: rErr } = await db.from("theme_analysis_results").select("status, themes").eq("analysis_id", id).maybeSingle();
  if (rErr) return fail("result", rErr.message);
  const callIds = (a.call_ids as string[]) ?? [];
  const analysis = { id: a.id, question: a.question, days: a.days, calls: callIds.length, createdAt: a.created_at, status: statusFor(r?.status as string | undefined, a.created_at as string) };
  if (!r || r.status !== "done") return NextResponse.json({ analysis, themes: [] });

  // F14.5 + 0411's rule for briefs: a summary drawn from calls is read only by someone who can open EVERY call it read —
  // titles and summaries can't be filtered call by call the way quotes are. Read through the caller's client.
  const { data: openable, error: oErr } = await db.from("coaching_sessions").select("id").in("id", callIds);
  if (oErr) return fail("calls", oErr.message);
  if ((openable ?? []).length < callIds.length) return NextResponse.json({ analysis: { ...analysis, restricted: true }, themes: [] });

  // Every supporting line, read through the caller's client: only lines of calls they can open come back (F14.5).
  const themes = (r.themes ?? []) as Theme[];
  const wanted = themes.flatMap((t) => [...t.quotes, ...t.subthemes.flatMap((s) => s.quotes)]);
  const sessions = [...new Set(wanted.map((q) => callIds[q.call - 1]).filter((x): x is string => !!x))];
  const text = new Map<string, string>();
  const labelOf = new Map<string, string | null>();
  if (sessions.length) {
    // One read per call with only that call's line numbers (review 2026-12-02: a calls × lines cross-read capped at 1000
    // rows dropped quotes). Customer lines only — a re-transcribe that moved a line never shows the rep's words as evidence.
    const seqsOf = new Map<string, number[]>();
    for (const q of wanted) {
      const sid = callIds[q.call - 1];
      if (sid) seqsOf.set(sid, [...(seqsOf.get(sid) ?? []), q.seq]);
    }
    const reads = await Promise.all(
      [...seqsOf].map(([sid, seqs]) => db.from("coaching_transcript_segments_current").select("session_id, seq, text").eq("session_id", sid).eq("speaker", "customer").in("seq", [...new Set(seqs)])),
    );
    const bad = reads.find((x) => x.error);
    if (bad?.error) return fail("lines", bad.error.message);
    for (const x of reads) for (const l of (x.data ?? []) as Array<{ session_id: string; seq: number; text: string }>) text.set(`${l.session_id}|${l.seq}`, l.text);
    const { data: calls, error: cErr } = await db.from("coaching_sessions").select("id, client_label").in("id", sessions);
    if (cErr) return fail("calls", cErr.message);
    for (const c of (calls ?? []) as Array<{ id: string; client_label: string | null }>) labelOf.set(String(c.id), c.client_label);
  }
  const resolve = (qs: Array<{ call: number; seq: number }>) =>
    qs.flatMap((q) => {
      const sid = callIds[q.call - 1];
      const t = sid ? text.get(`${sid}|${q.seq}`) : undefined;
      return sid && t ? [{ sessionId: sid, seq: q.seq, text: t, label: labelOf.get(sid) ?? null }] : [];
    });
  // C-CS-03: how common each theme is — the calls it came up on (the AI read's list, checked against the excerpt), and the
  // accounts behind them through the calls' deals (the caller's reads). A failed account read leaves accounts out (null);
  // an analysis read before the list existed has no count (null), never zero.
  // C-CI-52 (Gong "detected in X% of active deals"): the OPEN deals behind the calls, from the same links and deal read.
  const accountOf = new Map<string, string>();
  const openDealsOf = new Map<string, Set<string>>();
  let accountsOk = true;
  const links = await db.from("remote_prospect_calls").select("session_id, prospect_id").in("session_id", callIds);
  if (links.error) accountsOk = false;
  else {
    const pids = [...new Set(((links.data ?? []) as Array<{ prospect_id: string }>).map((l) => String(l.prospect_id)))];
    const ps = pids.length ? await db.from("remote_prospects_current").select("id, account_id, status").in("id", pids) : { data: [], error: null };
    if (ps.error) accountsOk = false;
    else {
      const deals = (ps.data ?? []) as Array<{ id: string; account_id: string | null; status?: string | null }>;
      const acc = new Map(deals.filter((x) => x.account_id).map((x) => [String(x.id), String(x.account_id)]));
      const open = new Set(deals.filter((x) => x.status === "open").map((x) => String(x.id)));
      for (const l of (links.data ?? []) as Array<{ session_id: string; prospect_id: string }>) {
        const a = acc.get(String(l.prospect_id));
        if (a) accountOf.set(String(l.session_id), a);
        if (open.has(String(l.prospect_id))) openDealsOf.set(String(l.session_id), new Set([...(openDealsOf.get(String(l.session_id)) ?? []), String(l.prospect_id)]));
      }
    }
  }
  const accountsIn = (sids: string[]) => new Set(sids.map((x) => accountOf.get(x)).filter((x): x is string => !!x)).size;
  const openDealsIn = (sids: string[]) => new Set(sids.flatMap((x) => [...(openDealsOf.get(x) ?? [])])).size;
  return NextResponse.json({
    analysis: { ...analysis, accounts: accountsOk ? accountsIn(callIds) : null, openDeals: accountsOk ? openDealsIn(callIds) : null },
    themes: themes.map((t) => {
      const sids = t.calls ? t.calls.map((n) => callIds[n - 1]).filter((x): x is string => !!x) : null;
      return {
        title: t.title,
        summary: t.summary,
        calls: sids ? sids.length : null,
        accounts: sids && accountsOk ? accountsIn(sids) : null,
        openDeals: sids && accountsOk ? openDealsIn(sids) : null,
        quotes: resolve(t.quotes),
        subthemes: t.subthemes.map((s) => ({ title: s.title, quotes: resolve(s.quotes) })),
      };
    }),
  });
}

async function remainingThisMonth(db: Db, companyId: string): Promise<number | null> {
  const start = new Date();
  start.setUTCDate(1);
  start.setUTCHours(0, 0, 0, 0);
  const { count, error } = await db.from("theme_analyses").select("id", { count: "exact", head: true }).eq("company_id", companyId).gte("created_at", start.toISOString());
  if (error) return null;
  return Math.max(0, MONTHLY_CAP - (count ?? 0));
}

export async function POST(req: NextRequest) {
  const limited = rateLimit(req, { id: "remote-themes-run", windowMs: 60_000, max: 3 });
  if (limited) return limited;
  const mgr = await salesCoachManagerOrRefusal(req);
  if (mgr instanceof NextResponse) return mgr;
  const body = await readBody(req, Post);
  if (body instanceof NextResponse) return body;
  const db = callerScopedDb(req) ?? (await createClient());
  const fail = (what: string, msg: string) => {
    console.error(`[themes] ${what} failed company=${mgr.companyId}: ${msg}`);
    return NextResponse.json({ error: "Couldn't start the analysis." }, { status: 500 });
  };

  const left = await remainingThisMonth(db, mgr.companyId);
  if (left === null) return fail("quota", "count failed");
  if (left <= 0) return NextResponse.json({ error: `Your company has used this month's ${MONTHLY_CAP} analyses. They reset on the 1st.` }, { status: 429 });

  // The calls: the most recent sales calls the manager can open (their own client: tree, hidden and private rules apply).
  const since = new Date(Date.now() - body.days * DAY).toISOString();
  const callsQuery = () =>
    db
      .from("coaching_sessions")
      .select("id")
      .in("context", [...REMOTE_CONTEXTS])
      .neq("status", "active")
      .not("session_kind", "in", `(${NON_SALES_KINDS.join(",")})`)
      .gte("started_at", since)
      .order("started_at", { ascending: false })
      .order("id");
  // Without a tracker only the newest SCAN_CAP calls are ever read, so 400 is plenty. With one, every call in the
  // window is a candidate (review 2026-12-20): a tracker that fired only on older calls was reported as "no call has
  // the tracker" when the newest 400 were all quiet.
  const { data: calls, error: cErr } = body.trackerId
    ? await fetchAllPagedResult<{ id: string }>((f, t) => callsQuery().range(f, t), { label: "theme calls", maxRows: 20_000 })
    : await callsQuery().limit(400);
  if (cErr) return fail("calls", cErr.message);
  let ids = ((calls ?? []) as Array<{ id: string }>).map((c) => String(c.id));
  // F14.2: only the calls where the chosen tracker fired.
  if (body.trackerId && ids.length) {
    const fired = new Map<string, number[]>(); // call → the transcript versions its hits are on
    for (let i = 0; i < ids.length; i += 150) {
      // Paged to the end (review 2026-12-02: a 1000-row cap silently dropped calls for a tracker that fires often).
      const chunk = ids.slice(i, i + 150);
      const { data: hits, error: hErr } = await fetchAllPagedResult<{ id: number; session_id: string; transcript_version: number | null }>(
        (f, t) => db.from("tracker_hits").select("id, session_id, transcript_version").eq("tracker_id", body.trackerId!).in("session_id", chunk).order("id").range(f, t),
        { label: "theme tracker hits" },
      );
      if (hErr) return fail("tracker hits", hErr.message);
      for (const h of hits ?? []) fired.set(String(h.session_id), [...(fired.get(String(h.session_id)) ?? []), Math.max(1, Number(h.transcript_version) || 1)]);
    }
    // Only calls whose CURRENT transcript has the tracker (2026-12-15): a trimmed or corrected call keeps its old
    // version's hits. The version is the one rule's (currentTranscriptVersions); a failed read fails the analysis.
    const current = fired.size ? await currentTranscriptVersions(db, [...fired.keys()]) : new Map<string, number>();
    if (!current) return fail("transcript versions", "currentTranscriptVersions");
    ids = ids.filter((id) => (fired.get(id) ?? []).includes(current.get(id) ?? -1));
  }

  // The customers' lines, call by call, newest first, until MAX_CALLS calls have something said.
  const withLines: CallLines[] = [];
  const callIds: string[] = [];
  let budget = 0;
  // At most SCAN_CAP calls looked at (one small read each), so a window of silent calls can't run hundreds of reads.
  for (const sid of ids.slice(0, SCAN_CAP)) {
    if (withLines.length >= MAX_CALLS) break;
    const { data: lines, error: lErr } = await fetchAllPagedResult<{ seq: number; text: string }>(
      (f, t) => db.from("coaching_transcript_segments_current").select("seq, text").eq("session_id", sid).eq("speaker", "customer").order("seq").range(f, t),
      { label: "theme lines", maxRows: MAX_LINES_PER_CALL * 3 },
    );
    if (lErr) return fail("lines", lErr.message);
    const usable = (lines ?? []).filter((l) => l.text.trim().split(/\s+/).length >= 4).slice(0, MAX_LINES_PER_CALL);
    if (!usable.length) continue;
    const size = usable.reduce((n, l) => n + Math.min(l.text.length, 300) + 8, 0);
    if (budget + size > PROMPT_BUDGET) break;
    budget += size;
    callIds.push(sid);
    withLines.push({ ref: callIds.length, lines: usable });
  }
  if (!withLines.length)
    return NextResponse.json({ error: body.trackerId ? "No call in that window has the tracker and something the customer said." : "No call in that window has anything the customer said yet." }, { status: 400 });

  const admin = createAdminClient();
  const { data: a, error: aErr } = await admin
    .from("theme_analyses")
    .insert({ company_id: mgr.companyId, created_by: mgr.userId, question: body.question, days: body.days, tracker_id: body.trackerId ?? null, call_ids: callIds })
    .select("id")
    .maybeSingle();
  if (aErr || !a) return fail("record", aErr?.message ?? "no row");
  const analysisId = String(a.id);

  after(async () => {
    let status: "done" | "unusable" | "failed" = "failed";
    let themes: Theme[] = [];
    try {
      const r = await themeSpotterCoach({ companyId: mgr.companyId, systemPrompt: THEME_SYSTEM + CONVERSATION_IS_DATA, userMessage: themePrompt(body.question, withLines) });
      if (!r.suppressed && r.text.trim()) {
        const parsed = parseThemes(r.text, withLines);
        if (parsed) {
          status = "done";
          themes = parsed;
        } else status = "unusable";
      }
    } catch (e) {
      console.error(`[themes] read failed analysis=${analysisId}:`, e);
    }
    const { error } = await admin.from("theme_analysis_results").insert({ analysis_id: analysisId, company_id: mgr.companyId, status, themes });
    if (isCallErasedRefusal(error)) {
      // A call was erased while this read ran (0618): its themes are not stored; the read ends as failed, with no words.
      const { error: fErr } = await admin.from("theme_analysis_results").insert({ analysis_id: analysisId, company_id: mgr.companyId, status: "failed", themes: [] });
      if (fErr && fErr.code !== "23505") console.error(`[themes] failed-result write failed analysis=${analysisId}: ${fErr.message}`);
    } else if (error && error.code !== "23505") console.error(`[themes] result write failed analysis=${analysisId}: ${error.message}`);
  });
  return NextResponse.json({ id: analysisId, calls: callIds.length }, { status: 202 });
}
