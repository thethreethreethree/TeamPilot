import { getScheduleSettings } from "@/lib/schedule/settings";
import { fetchAllPagedInResult, readIn } from "@/lib/supabase/paginate";
import { NextRequest, NextResponse } from "next/server";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { readAdoptionInputs } from "@/lib/coach/remote/adoptionRead";
import { trackerListensSince } from "@/lib/coach/remote/trackers";
import { playEffectiveness, type PlayMessage, type SalesPlay } from "@/lib/coach/remote/salesPlays";

/**
 * GET /api/coach/remote/plays/[pid]/report — how often a play was run and what happened alongside it (gap C-AI-48
 * "play effectiveness", 2027-01-02). The same reads message adoption uses (adoptionRead.ts) and the one counting rule
 * (salesPlays.ts playEffectiveness), through the CALLER's client: a manager sees the reps in their tree, a rep their
 * own calls (the rep sees what the manager sees about them). A failed read is a 500, never a lower rate.
 *
 *   { play, calls, ran, rate, messages[{ trackerId, name, said, rate }], reps[{ repId, name, calls, ran, rate }],
 *     deals: { deals, said (= ran on at least one call), outcomes } }
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(req: NextRequest, { params }: { params: Promise<{ pid: string }> }) {
  const limited = rateLimit(req, { id: "remote-plays-report", windowMs: 60_000, max: 20, perCaller: true });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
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

  // The messages as they listen now, live or not (a switched-off message still has its hits until it was switched off).
  const { data: trackers, error: tErr } = await readIn(
    play.trackerIds,
    (chunk) => db.from("keyword_trackers").select("id, name, created_at, live_at, starts_on, ends_on, channels, stages, kind, active, draft").in("id", chunk),
    { cap: play.trackerIds.length },
  );
  if (tErr) return fail("messages", tErr.message);
  const messages = (trackers ?? []) as Array<PlayMessage & { active: boolean; draft: boolean | null }>;
  const nameOf = new Map(messages.map((m) => [String(m.id), m.name]));

  // Calls from the later of the play's launch and the first message going live: nothing earlier can count.
  const since = new Date(Math.max(Date.parse(play.createdAt), ...messages.map((m) => Date.parse(trackerListensSince(m))))).toISOString();
  const staged = messages.some((m) => m.stages && m.stages.length);
  const inputs = await readAdoptionInputs(db, play.trackerIds, since, staged ? { companyId: ctx.companyId } : null, { smart: messages.some((m) => m.kind === "smart") });
  if (!inputs) return fail("calls");

  // Which deal each call is on, its status and when it closed — the caller's access, as the adoption board's deal view.
  const dealOf = new Map<string, string>();
  const statusOf = new Map<string, string>();
  const closedAtOf = new Map<string, string>();
  const sessionIds = [...new Set(inputs.calls.map((c) => String(c.sessionId)))];
  const links = await fetchAllPagedInResult<{ session_id: string; prospect_id: string }>(
    sessionIds,
    (chunk, from, to) => db.from("remote_prospect_calls").select("session_id, prospect_id").in("session_id", chunk).order("session_id").range(from, to),
    { label: "play deal links" },
  );
  if (links.error) return fail("deal links", links.error.message);
  for (const l of links.data ?? []) dealOf.set(String(l.session_id), String(l.prospect_id));
  const dealIds = [...new Set(dealOf.values())];
  const status = await fetchAllPagedInResult<{ id: string; status: string }>(
    dealIds,
    (chunk, from, to) => db.from("remote_prospects_current").select("id, status").in("id", chunk).order("id").range(from, to),
    { label: "play deal status" },
  );
  if (status.error) return fail("deal status", status.error.message);
  for (const d of status.data ?? []) statusOf.set(String(d.id), String(d.status));
  const closedIds = dealIds.filter((id) => statusOf.get(id) === "won" || statusOf.get(id) === "lost");
  for (let i = 0; i < closedIds.length; i += 150) {
    const chunk = closedIds.slice(i, i + 150);
    const { data: signals, error: gErr } = (await db.rpc("rss_deal_signals", { p_ids: chunk })) as { data: Array<{ prospect_id: string; closed_at: string | null }> | null; error: { message: string } | null };
    if (gErr) return fail("deal closes", gErr.message);
    for (const g of signals ?? []) if (g.closed_at) closedAtOf.set(String(g.prospect_id), g.closed_at);
  }

  const { timezone: timeZone, workweekStart: weekStart } = await getScheduleSettings(createAdminClient(), ctx.companyId);
  const live = messages.filter((m) => m.active && !m.draft);
  const result = playEffectiveness(play, live, inputs.calls, inputs.hitsByTracker, { timeZone, weekStart, smartUnread: inputs.smartUnread }, { dealOf, statusOf, closedAtOf });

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
    // A message switched off since the launch can't be heard any more, so no call can run the whole play: said, not hidden.
    switchedOff: play.trackerIds.filter((id) => !live.some((m) => String(m.id) === id)).map((id) => ({ trackerId: id, name: nameOf.get(id) ?? "A message you can't see" })),
    calls: result.calls,
    ran: result.ran,
    rate: result.rate,
    messages: result.messages.map((m) => ({ ...m, name: nameOf.get(m.trackerId) ?? "A message you can't see" })),
    reps: result.reps.map((x) => ({ ...x, name: repName.get(x.repId) ?? "Unnamed teammate" })),
    deals: result.deals ? { deals: result.deals.deals, ran: result.deals.said, outcomes: result.deals.outcomes } : null,
  });
}
