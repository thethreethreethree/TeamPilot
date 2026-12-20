import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { rateLimit } from "@/lib/api/rateLimit";
import { fetchAllPagedResult } from "@/lib/supabase/paginate";
import { STRONG_SESSION_THRESHOLD } from "@/lib/coach/gamification/bands";
import { deriveMilestoneDates } from "@/lib/coach/gamification/milestones";
import { contextsOf, type CallModule } from "@/lib/coach/sessionContext";

/**
 * GET /api/coach/gamification/my-points — the signed-in rep's OWN points history: each banked session's points +
 * band + a link to its after-pitch (the private detail view). Reads the caller's own ledger rows via RLS (owner
 * read); this is their private data, not the public board. Powers the "Your progress" trend on the scoreboard.
 *
 * The summary (total / avg / sessions) is computed over the rep's FULL history, paged past the 1000-row cap, so it
 * matches the leaderboard's authoritative SUM for the same rep. A prior `.limit(200)` here diverged from the board
 * past 200 sessions AND (being ascending+limit) surfaced the OLDEST 200, not the recent ones — the silent-truncation
 * class. The per-session `rows` returned for the trend are then bounded to the most RECENT window for payload size.
 */
const TREND_WINDOW = 200;

export async function GET(req: NextRequest) {
  const limited = rateLimit(req, { id: "gamification-my-points", windowMs: 60_000, max: 120 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req); // web cookie OR mobile Bearer (so the native app reuses this route)
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });

  // Caller-scoped read: the mobile Bearer client (auth.uid() resolves so the owner-RLS applies) or the web cookie
  // client. The eq(agent_id) below is belt-and-suspenders on top of RLS.
  const supabase = callerScopedDb(req) ?? (await createClient());
  // Whose points (founder 2026-11-22): Sales Coach's (in-person, the default) or Remote Sales' (phone + video calls).
  const scope: CallModule = new URL(req.url).searchParams.get("module") === "remote_sales" ? "remote_sales" : "sales_coach";
  // RLS: the caller reads their OWN ledger rows (agent_id = auth.uid()). session_score rows only — the per-session
  // banks (not corrections), oldest→newest so the trend reads left-to-right. Paged so the summary is over the FULL
  // set (not a truncated page), keeping total/avg/sessions consistent with the board.
  type LedgerRow = { session_id: string | null; points: number; detail: { band?: string } | null; created_at: string };
  const { data, error } = await fetchAllPagedResult<LedgerRow>(
    (from, to) =>
      supabase
        .from("agent_point_ledger_by_channel")
        .select("session_id, points, detail, created_at")
        .in("channel", [...contextsOf(scope)]) // this module's calls only (0301, founder 2026-11-22)
        .eq("agent_id", ctx.userId)
        .eq("reason", "session_score")
        .order("created_at", { ascending: true })
        .order("id", { ascending: true }).range(from, to),
    { label: "my-points ledger" },
  );
  if (error || !data) {
    // eslint-disable-next-line no-console
    console.error("[gamification-my-points] error:", error?.message);
    return NextResponse.json({ error: "Couldn't load your points." }, { status: 500 });
  }

  const all = data.map((r) => ({
    session_id: r.session_id,
    points: r.points,
    band: (r.detail?.band ?? null) as string | null,
    created_at: r.created_at,
  }));
  // Authoritative summary over the FULL history (matches the leaderboard). `strong` is counted here (not derived on
  // the client from the truncated `rows`) so the Arena's "strong sessions X/Y" stays consistent — X and Y both over
  // the full history, never X over the recent window and Y over everything.
  const total = all.reduce((s, r) => s + r.points, 0);
  const avg = all.length ? Math.round((total / all.length) * 10) / 10 : 0;
  const strong = all.filter((r) => r.points >= STRONG_SESSION_THRESHOLD).length;
  // Milestone earned-at (GAM-R13): DERIVED from the full immutable history here (the Arena only gets the recent
  // window, so it can't see the first/100th pitch). Deal milestones come from the rep's own sold sessions. Sold
  // dates are best-effort — a failed read just leaves the deal/closer dates null, never blocks the points payload.
  // Paged like the ledger above (review 2026-12-15): one read stops at the API's 1000 rows, so a rep past 1000 sales
  // would have read "Deals closed 1000" for ever.
  const { data: sold, error: soldErr } = await fetchAllPagedResult<{ created_at: string }>(
    (from, to) =>
      supabase
        .from("coaching_sessions")
        .select("created_at")
        .in("context", [...contextsOf(scope)]) // this module's calls only (0301, founder 2026-11-22)
        .eq("agent_id", ctx.userId)
        .eq("outcome", "sold")
        .order("created_at", { ascending: true })
        .order("id", { ascending: true })
        .range(from, to),
    { label: "my-points sold" },
  );
  // A failed read is not an empty list (review 2026-12-14): it showed real records as none.
  // Said like the ledger's own failure (2026-12-21): a throw here answered a bare 500 the page could not read.
  if (soldErr || !sold) {
    console.error("[gamification-my-points] sold read failed:", soldErr?.message ?? "no rows");
    return NextResponse.json({ error: "Couldn't load your points." }, { status: 500 });
  }
  const milestones = deriveMilestoneDates(
    all,
    (sold ?? []).map((s) => String((s as { created_at: string }).created_at)),
  );

  // Trend payload: the most RECENT window, still ascending so it reads left→right.
  const rows = all.slice(-TREND_WINDOW);
  // `deals`: the rep's own sold calls in this module. The leaderboard withholds every row from a non-manager, so
  // without this the Arena showed "Deals closed 0" to every rep whatever they had closed (review 2026-12-14).
  const deals = (sold ?? []).length;
  return NextResponse.json({ rows, total, avg, sessions: all.length, strong, milestones, deals });
}
