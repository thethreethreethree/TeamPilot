import { getScheduleSettings, todayInTz } from "@/lib/schedule/settings";
import { NextRequest, NextResponse } from "next/server";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { readPlayReports } from "@/lib/coach/remote/playReports";
import { readIn } from "@/lib/supabase/paginate";
import { playIsFor, playStatus, type SalesPlay } from "@/lib/coach/remote/salesPlays";
import { requireSalesCoachManager } from "@/lib/api/requireSalesCoachManager";

/**
 * GET /api/coach/remote/plays/compare — the plays side by side: which ones reps run, and what happened to the deals
 * where they did against where they didn't (gap C-DASH-23 "which tactics convert better", 2027-01-02). The latest
 * COMPARE_MAX plays that have started, each counted by the same reads and rule as its own report (playReports.ts,
 * CLAUDE.md §2.2). Through the CALLER's client: a manager sees the reps in their tree, a rep their own calls.
 * A failed read is a 500, never a lower rate; when only some plays' calls couldn't be read (each play is read over its own
 * days, cross-exam round 75), those rows say so (`unread: true`) and the others answer. A rep is shown the plays that are
 * for them (supervisor round 75): a play for other reps has none of their calls, so its row would read as empty.
 *
 *   { plays: [{ id, name, status, stoppedAt, calls, ran, rate, switchedOff, switchedOffUntimed, deals: { deals, ran, outcomes } | null }
 *            | { id, name, status, stoppedAt, unread: true }], more: boolean }
 */
export const maxDuration = 60;
const COMPARE_MAX = 20;
const MISSING = new Set(["PGRST205", "42P01"]);

type PlayRow = { id: string; name: string; why: string | null; tracker_ids: string[]; rep_ids: string[] | null; starts_on: string; ends_on: string | null; created_at: string };

export async function GET(req: NextRequest) {
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  // Signed in first, then limited per person: a per-caller bucket named without the user is one bucket for everyone
  // (supervisor round 74).
  const limited = rateLimit(req, { id: `remote-plays-compare:${ctx.userId}`, windowMs: 60_000, max: 10, perCaller: true });
  if (limited) return limited;
  const db = callerScopedDb(req) ?? (await createClient());
  const fail = (what: string, msg?: string) => {
    console.error(`[plays/compare] ${what} failed company=${ctx.companyId}: ${msg ?? ""}`);
    return NextResponse.json({ error: "Couldn't compare the plays." }, { status: 500 });
  };

  const { data: rows, error } = await db.from("sales_plays").select("id, name, why, tracker_ids, rep_ids, starts_on, ends_on, created_at").order("created_at", { ascending: false }).limit(200);
  if (error) {
    if (MISSING.has(String(error.code))) return NextResponse.json({ error: "Sales plays aren't switched on for this company yet." }, { status: 503 });
    return fail("plays", error.message);
  }
  // The stops of these plays, by id (cross-exam round 74), never a capped read of every stop in the company.
  const playIds = ((rows ?? []) as PlayRow[]).map((r) => String(r.id));
  const { data: stops, error: sErr } = await readIn(playIds, (chunk) => db.from("sales_play_stops").select("play_id, stopped_at").in("play_id", chunk), { cap: playIds.length });
  if (sErr) return fail("stops", sErr.message);
  const stoppedAt = new Map(((stops ?? []) as Array<{ play_id: string; stopped_at: string }>).map((s) => [String(s.play_id), s.stopped_at]));
  const { timezone: timeZone, workweekStart: weekStart } = await getScheduleSettings(createAdminClient(), ctx.companyId);
  const today = todayInTz(timeZone);
  const started: SalesPlay[] = ((rows ?? []) as PlayRow[])
    .map((r) => ({ id: r.id, name: r.name, why: r.why, trackerIds: r.tracker_ids ?? [], repIds: r.rep_ids, startsOn: r.starts_on, endsOn: r.ends_on, createdAt: r.created_at, stoppedAt: stoppedAt.get(String(r.id)) ?? null }))
    // A play that hasn't started has no calls: it isn't compared, nor counted against the limit.
    .filter((p) => playStatus(p, today) !== "upcoming");
  const manager = await requireSalesCoachManager(req);
  const mine = manager ? started : started.filter((p) => playIsFor(p, ctx.userId));
  const shown = mine.slice(0, COMPARE_MAX);

  const read = await readPlayReports(db, ctx.companyId, shown, { timeZone, weekStart });
  if ("failed" in read) return fail(read.failed, read.message);
  if (read.unread.length) console.error(`[plays/compare] calls unread for ${read.unread.length} play(s) company=${ctx.companyId}`);
  const byPlay = new Map(read.reports.map((x) => [x.play.id, x]));
  return NextResponse.json({
    plays: shown.map((play) => {
      const head = { id: play.id, name: play.name, status: playStatus(play, today), stoppedAt: play.stoppedAt };
      const x = byPlay.get(play.id);
      if (!x) return { ...head, unread: true as const };
      return {
        ...head,
        calls: x.result.calls,
        ran: x.result.ran,
        rate: x.result.rate,
        switchedOff: x.switchedOff.length,
        // Switched off before the time was kept: calls after it still count it, so the row can't say they're judged without it
        // (review round 76).
        switchedOffUntimed: x.switchedOff.filter((m) => !m.at).length,
        deals: x.result.deals ? { deals: x.result.deals.deals, ran: x.result.deals.said, outcomes: x.result.deals.outcomes } : null,
      };
    }),
    more: mine.length > shown.length,
  });
}
