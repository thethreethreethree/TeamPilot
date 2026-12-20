import { NextRequest, NextResponse } from "next/server";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { fetchAllPagedInResult } from "@/lib/supabase/paginate";
import { REMOTE_CONTEXTS } from "@/lib/coach/sessionContext";
import { NON_SALES_KINDS } from "@/lib/coach/v5/nonSalesSubjects";
import { audioBaseIso } from "@/lib/coach/v5/segmentTiming";
import { REQUEST_PREFILTER, requestCategory, type RequestCategory } from "@/lib/coach/remote/requestPhrases";

/**
 * GET /api/coach/remote/feature-requests/suggested?days=90|365 — customer lines that read like a feature request and are
 * not flagged yet (Gong gap C-CS-06), for a person to flag. Nothing is filed here and no AI is called: the lines are
 * matched by requestPhrases.ts, and the person files a request through POST /api/coach/remote/:id/feature-requests.
 *
 * Read through the CALLER's client, so only calls they can open are read (a hidden call is never listed, and its lines
 * are never read). The newest CALL_CAP sales calls in the window are read, and at most SUGGEST_CAP lines returned, newest
 * call first; `more` says when there were more.
 */
const DAY = 86_400_000;
const CALL_CAP = 300;
const SUGGEST_CAP = 40;

type Call = { id: string; started_at: string; audio_started_at: string | null; client_label: string | null };
type Seg = { id: number; session_id: string; seq: number; spoken_at: string | null; text: string | null };

export async function GET(req: NextRequest) {
  const limited = rateLimit(req, { id: "remote-feature-requests-suggested", windowMs: 60_000, max: 20 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const days = new URL(req.url).searchParams.get("days") === "365" ? 365 : 90;
  const since = new Date(Date.now() - days * DAY).toISOString();
  const db = callerScopedDb(req) ?? (await createClient());
  const fail = (what: string, msg: string) => {
    console.error(`[feature-requests/suggested] ${what} read failed company=${ctx.companyId}: ${msg}`);
    return NextResponse.json({ error: "Couldn't look for possible requests." }, { status: 500 });
  };

  // Sales calls only: a meeting or huddle is not a customer asking for something.
  // The newest CALL_CAP only, in one bounded read: a year of calls is never read line by line.
  const calls = await db
    .from("coaching_sessions")
    .select("id, started_at, audio_started_at, client_label")
    .in("context", [...REMOTE_CONTEXTS])
    .neq("status", "active")
    .not("session_kind", "in", `(${NON_SALES_KINDS.join(",")})`)
    .gte("started_at", since)
    .order("started_at", { ascending: false })
    .order("id")
    .limit(CALL_CAP);
  if (calls.error) return fail("calls", calls.error.message);
  const list = (calls.data ?? []) as Call[];
  if (list.length === 0) return NextResponse.json({ available: true, days, calls: 0, suggestions: [], more: false });
  const ids = list.map((c) => String(c.id));

  const [segs, flagged] = await Promise.all([
    fetchAllPagedInResult<Seg>(
      ids,
      (chunk, f, t) =>
        db
          .from("coaching_transcript_segments_current")
          .select("id, session_id, seq, spoken_at, text")
          .in("session_id", chunk)
          .eq("speaker", "customer")
          .filter("text", "imatch", REQUEST_PREFILTER)
          .order("id")
          .range(f, t),
      { label: "suggested request lines", maxRows: 20_000 },
    ),
    fetchAllPagedInResult<{ id: number; session_id: string; seq: number }>(
      ids,
      (chunk, f, t) => db.from("feature_requests").select("id, session_id, seq").in("session_id", chunk).order("id").range(f, t),
      { label: "flagged requests" },
    ),
  ]);
  if (segs.error) return fail("lines", segs.error.message);
  // A company without 0488 has nothing flagged: every match is new. Any other failure is said.
  if (flagged.error && !/PGRST205|42P01|feature_requests/.test(flagged.error.message)) return fail("flagged", flagged.error.message);
  const done = new Set((flagged.data ?? []).map((r) => `${r.session_id}|${r.seq}`));

  const callOf = new Map(list.map((c) => [String(c.id), c]));
  const order = new Map(ids.map((id, i) => [id, i]));
  const found: Array<{ sessionId: string; seq: number; t: number | null; text: string; category: RequestCategory; label: string | null; startedAt: string }> = [];
  for (const s of segs.data ?? []) {
    const sid = String(s.session_id);
    if (done.has(`${sid}|${s.seq}`)) continue;
    const category = requestCategory(s.text);
    if (!category) continue;
    const c = callOf.get(sid);
    if (!c) continue;
    const words = (s.text ?? "").replace(/\s+/g, " ").trim();
    const base = audioBaseIso(c.started_at, c.audio_started_at);
    const ms = s.spoken_at && base ? Date.parse(s.spoken_at) - Date.parse(base) : NaN;
    found.push({
      sessionId: sid,
      seq: Number(s.seq),
      t: Number.isFinite(ms) && ms >= 0 ? Math.floor(ms / 1000) : null,
      text: words.length > 300 ? `${words.slice(0, 299)}…` : words,
      category,
      label: c.client_label,
      startedAt: c.started_at,
    });
  }
  found.sort((a, b) => (order.get(a.sessionId)! - order.get(b.sessionId)!) || a.seq - b.seq);
  return NextResponse.json({ available: true, days, calls: list.length, suggestions: found.slice(0, SUGGEST_CAP), more: found.length > SUGGEST_CAP });
}
