import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchAllPagedInResult, readIn } from "@/lib/supabase/paginate";
import { readAdoptionInputs } from "./adoptionRead";
import { trackerListensSince } from "./trackers";
import { playEffectiveness, type PlayEffectiveness, type PlayMessage, type SalesPlay } from "./salesPlays";

/**
 * The reads behind a play's report, for one play (its Report) or several side by side (Compare plays, gap C-DASH-23,
 * 2027-01-02). One read of the messages, the calls and the deals for every play together, then the one counting rule
 * (salesPlays.ts playEffectiveness) per play, so a play's row in the comparison and its own report always agree
 * (CLAUDE.md §2.2). Through the CALLER's client: a manager sees the reps in their tree, a rep their own calls.
 * Any failed read answers `{ failed }`, never a lower rate.
 */
export type PlayReport = {
  play: SalesPlay;
  result: PlayEffectiveness;
  /** Messages switched off (or unreadable) since the launch: a call after the switch-off can't run the whole play. */
  switchedOff: Array<{ trackerId: string; name: string }>;
  nameOf: Map<string, string>;
};

type TrackerRow = PlayMessage & { active: boolean; draft: boolean | null };

export async function readPlayReports(
  db: SupabaseClient,
  companyId: string,
  plays: SalesPlay[],
  opts: { timeZone: string; weekStart: number | null },
): Promise<{ reports: PlayReport[] } | { failed: string; message?: string }> {
  if (!plays.length) return { reports: [] };
  const ids = [...new Set(plays.flatMap((p) => p.trackerIds))];
  // The messages as they listen now, live or not (a switched-off message still has its hits until it was switched off).
  const { data: trackers, error: tErr } = await readIn(
    ids,
    (chunk) => db.from("keyword_trackers").select("id, name, created_at, live_at, starts_on, ends_on, channels, stages, kind, active, draft").in("id", chunk),
    { cap: ids.length },
  );
  if (tErr) return { failed: "messages", message: tErr.message };
  const messages = (trackers ?? []) as TrackerRow[];
  const byId = new Map(messages.map((m) => [String(m.id), m]));
  const nameOf = new Map(messages.map((m) => [String(m.id), m.name]));

  // Each play counts calls from the later of its launch and its first message going live; the read starts at the
  // earliest of those, and playEffectiveness keeps each play to its own days.
  const sinceOf = (p: SalesPlay) =>
    Math.max(Date.parse(p.createdAt), ...p.trackerIds.map((id) => byId.get(id)).filter((m): m is TrackerRow => !!m).map((m) => Date.parse(trackerListensSince(m))));
  const since = new Date(Math.min(...plays.map(sinceOf))).toISOString();
  const staged = messages.some((m) => m.stages && m.stages.length);
  const inputs = await readAdoptionInputs(db, ids, since, staged ? { companyId } : null, { smart: messages.some((m) => m.kind === "smart") });
  if (!inputs) return { failed: "calls" };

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
  if (links.error) return { failed: "deal links", message: links.error.message };
  for (const l of links.data ?? []) dealOf.set(String(l.session_id), String(l.prospect_id));
  const dealIds = [...new Set(dealOf.values())];
  const status = await fetchAllPagedInResult<{ id: string; status: string }>(
    dealIds,
    (chunk, from, to) => db.from("remote_prospects_current").select("id, status").in("id", chunk).order("id").range(from, to),
    { label: "play deal status" },
  );
  if (status.error) return { failed: "deal status", message: status.error.message };
  for (const d of status.data ?? []) statusOf.set(String(d.id), String(d.status));
  const closedIds = dealIds.filter((id) => statusOf.get(id) === "won" || statusOf.get(id) === "lost");
  for (let i = 0; i < closedIds.length; i += 150) {
    const chunk = closedIds.slice(i, i + 150);
    const { data: signals, error: gErr } = (await db.rpc("rss_deal_signals", { p_ids: chunk })) as { data: Array<{ prospect_id: string; closed_at: string | null }> | null; error: { message: string } | null };
    if (gErr) return { failed: "deal closes", message: gErr.message };
    for (const g of signals ?? []) if (g.closed_at) closedAtOf.set(String(g.prospect_id), g.closed_at);
  }

  // Every message the play was launched with counts, switched off or not (supervisor round 74): switching a tracker
  // off keeps its hits, so a finished play's results stand. A switched-off message listens to no later call, so calls
  // after it was switched off count as not running the play, and the report says so.
  const liveIds = new Set(messages.filter((m) => m.active && !m.draft).map((m) => String(m.id)));
  const reports = plays.map((play) => ({
    play,
    result: playEffectiveness(play, messages, inputs.calls, inputs.hitsByTracker, { timeZone: opts.timeZone, weekStart: opts.weekStart, smartUnread: inputs.smartUnread }, { dealOf, statusOf, closedAtOf }),
    // A message switched off since the launch isn't heard on later calls: said, not hidden.
    switchedOff: play.trackerIds.filter((id) => !liveIds.has(id)).map((id) => ({ trackerId: id, name: nameOf.get(id) ?? "A message you can't see" })),
    nameOf,
  }));
  return { reports };
}
