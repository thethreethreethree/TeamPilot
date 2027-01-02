import { getScheduleSettings } from "@/lib/schedule/settings";
import { fetchAllPagedInResult } from "@/lib/supabase/paginate";
import { NextRequest, NextResponse } from "next/server";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { readPlayReports } from "@/lib/coach/remote/playReports";
import type { SalesPlay } from "@/lib/coach/remote/salesPlays";

/**
 * GET /api/coach/remote/plays/[pid]/report — how often a play was run and what happened alongside it (gap C-AI-48
 * "play effectiveness", 2027-01-02). The same reads message adoption uses (adoptionRead.ts) and the one counting rule
 * (salesPlays.ts playEffectiveness, read by playReports.ts as Compare plays reads it), through the CALLER's client: a manager sees the reps in their tree, a rep their
 * own calls (the rep sees what the manager sees about them). A failed read is a 500, never a lower rate.
 *
 *   { play, calls, ran, rate, messages[{ trackerId, name, said, rate }], reps[{ repId, name, calls, ran, rate }],
 *     deals: { deals, said (= ran on at least one call), outcomes } }
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(req: NextRequest, { params }: { params: Promise<{ pid: string }> }) {
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  // Signed in first, then limited per person: a per-caller bucket named without the user is one bucket for everyone
  // (supervisor round 74).
  const limited = rateLimit(req, { id: `remote-plays-report:${ctx.userId}`, windowMs: 60_000, max: 20, perCaller: true });
  if (limited) return limited;
  const { pid } = await params;
  if (!UUID.test(pid)) return NextResponse.json({ error: "That play doesn't exist." }, { status: 404 });
  const db = callerScopedDb(req) ?? (await createClient());
  const fail = (what: string, msg?: string) => {
    console.error(`[plays/report] ${what} failed company=${ctx.companyId}: ${msg ?? ""}`);
    return NextResponse.json({ error: "Couldn't build this play's report." }, { status: 500 });
  };

  const [{ data: row, error: pErr }, { data: stop, error: sErr }] = await Promise.all([
    db.from("sales_plays").select("id, name, why, tracker_ids, rep_ids, starts_on, ends_on, created_at").eq("id", pid).maybeSingle(),
    db.from("sales_play_stops").select("stopped_at").eq("play_id", pid).maybeSingle(),
  ]);
  if (pErr || sErr) return fail("play", (pErr ?? sErr)!.message);
  if (!row) return NextResponse.json({ error: "That play doesn't exist." }, { status: 404 });
  const r = row as { id: string; name: string; why: string | null; tracker_ids: string[]; rep_ids: string[] | null; starts_on: string; ends_on: string | null; created_at: string };
  const play: SalesPlay = { id: r.id, name: r.name, why: r.why, trackerIds: r.tracker_ids ?? [], repIds: r.rep_ids, startsOn: r.starts_on, endsOn: r.ends_on, createdAt: r.created_at, stoppedAt: (stop as { stopped_at: string } | null)?.stopped_at ?? null };

  const { timezone: timeZone, workweekStart: weekStart } = await getScheduleSettings(createAdminClient(), ctx.companyId);
  const read = await readPlayReports(db, ctx.companyId, [play], { timeZone, weekStart });
  if ("failed" in read) return fail(read.failed, read.message);
  const first = read.reports[0];
  if (!first) return fail("report");
  const { result, switchedOff, nameOf } = first;

  const repIds = result.reps.map((x) => x.repId);
  const names = await fetchAllPagedInResult<{ id: string; full_name: string | null }>(
    repIds,
    (chunk, from, to) => db.from("profiles").select("id, full_name").in("id", chunk).order("id").range(from, to),
    { label: "play rep names" },
  );
  if (names.error) return fail("rep names", names.error.message);
  const repName = new Map((names.data ?? []).map((p) => [String(p.id), p.full_name ?? "Unnamed teammate"]));

  return NextResponse.json({
    play: { id: play.id, name: play.name, why: play.why, startsOn: play.startsOn, endsOn: play.endsOn, stoppedAt: play.stoppedAt },
    // A message switched off since the launch isn't heard on later calls: said, not hidden.
    switchedOff,
    calls: result.calls,
    ran: result.ran,
    rate: result.rate,
    messages: result.messages.map((m) => ({ ...m, name: nameOf.get(m.trackerId) ?? "A message you can't see" })),
    reps: result.reps.map((x) => ({ ...x, name: repName.get(x.repId) ?? "Unnamed teammate" })),
    deals: result.deals ? { deals: result.deals.deals, ran: result.deals.said, outcomes: result.deals.outcomes } : null,
  });
}
