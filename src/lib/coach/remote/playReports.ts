import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchAllPagedInResult, readIn } from "@/lib/supabase/paginate";
import { readAdoptionInputs } from "./adoptionRead";
import type { AdoptionCall, AdoptionHit } from "./adoption";
import { trackerListensSince } from "./trackers";
import { addUnread } from "./smartScans";
import { playEffectiveness, type PlayEffectiveness, type PlayMessage, type SalesPlay } from "./salesPlays";

/**
 * The reads behind a play's report, for one play (its Report) or several side by side (Compare plays, gap C-DASH-23,
 * 2027-01-02). One read of the messages, the calls and the deals for every play together, then the one counting rule
 * (salesPlays.ts playEffectiveness) per play, so a play's row in the comparison and its own report always agree
 * (CLAUDE.md §2.2). Through the CALLER's client: a manager sees the reps in their tree, a rep their own calls.
 * Any failed read answers `{ failed }`, never a lower rate.
 *
 * Each play's calls are read from its start to its end (cross-exam round 75): the later of its launch and its first
 * message going live, to the earliest of its stop, the day after its end day, and now. Overlapping plays share one read;
 * an old play that ended long ago is its own small read, not a reason to read every call since it began. When one such
 * read fails, its plays are named in `unread` and the others still answer.
 */
export type PlayReport = {
  play: SalesPlay;
  result: PlayEffectiveness;
  /**
   * Messages switched off (or unreadable) since the launch. `at`: when it went off (0621); calls after that are judged
   * on the messages still on. null when the moment wasn't kept (switched off before 0621) or the message can't be read.
   */
  switchedOff: Array<{ trackerId: string; name: string; at: string | null }>;
  nameOf: Map<string, string>;
};

type TrackerRow = PlayMessage & { active: boolean; draft: boolean | null };

export async function readPlayReports(
  db: SupabaseClient,
  companyId: string,
  plays: SalesPlay[],
  opts: { timeZone: string; weekStart: number | null },
  now: number = Date.now(),
): Promise<{ reports: PlayReport[]; unread: string[] } | { failed: string; message?: string }> {
  if (!plays.length) return { reports: [], unread: [] };
  const ids = [...new Set(plays.flatMap((p) => p.trackerIds))];
  // The messages as they listen now, live or not (a switched-off message still has its hits until it was switched off).
  const { data: trackers, error: tErr } = await readIn(
    ids,
    (chunk) => db.from("keyword_trackers").select("id, name, created_at, live_at, deactivated_at, starts_on, ends_on, channels, stages, kind, active, draft").in("id", chunk),
    { cap: ids.length },
  );
  if (tErr) return { failed: "messages", message: tErr.message };
  const messages = (trackers ?? []) as TrackerRow[];
  const byId = new Map(messages.map((m) => [String(m.id), m]));
  const nameOf = new Map(messages.map((m) => [String(m.id), m.name]));

  // Each play counts calls from the later of its launch and its first message going live, to its end; playEffectiveness
  // keeps each play to its own days, so a window only has to contain them (the day after the end day + one more covers
  // every time zone).
  const sinceOf = (p: SalesPlay) =>
    Math.max(Date.parse(p.createdAt), ...p.trackerIds.map((id) => byId.get(id)).filter((m): m is TrackerRow => !!m).map((m) => Date.parse(trackerListensSince(m))));
  const endOf = (p: SalesPlay) =>
    Math.min(now, p.stoppedAt ? Date.parse(p.stoppedAt) : Infinity, p.endsOn ? Date.parse(`${p.endsOn}T00:00:00Z`) + 2 * DAY_MS : Infinity);
  const windows = playWindows(plays.map((p) => ({ id: p.id, from: sinceOf(p), to: endOf(p) })));
  const calls: PlayCalls["calls"] = [];
  const hitsByTracker: PlayCalls["hitsByTracker"] = new Map(ids.map((id) => [id, []]));
  const smartUnread: Set<string> & { only?: Map<string, Set<string>> } = new Set();
  const unread = new Set<string>();
  for (const w of windows) {
    const inW = plays.filter((p) => w.ids.includes(p.id));
    const wIds = [...new Set(inW.flatMap((p) => p.trackerIds))];
    const wMsgs = wIds.map((id) => byId.get(id)).filter((m): m is TrackerRow => !!m);
    const staged = wMsgs.some((m) => m.stages && m.stages.length);
    const got = await readAdoptionInputs(db, wIds, new Date(w.from).toISOString(), staged ? { companyId } : null, { smart: wMsgs.some((m) => m.kind === "smart"), until: new Date(w.to).toISOString() });
    if (!got) {
      for (const id of w.ids) unread.add(id);
      continue;
    }
    calls.push(...got.calls);
    for (const [t, hs] of got.hitsByTracker) hitsByTracker.get(t)?.push(...hs);
    addUnread(smartUnread, got.smartUnread);
  }
  if (unread.size === plays.length) return { failed: "calls" };
  const inputs = { calls, hitsByTracker, smartUnread };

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
  // off keeps its hits, so a finished play's results stand. A switched-off message is asked of the calls before it went
  // off (0621; review round 75), the way the rep's live guide stops showing it then.
  const liveIds = new Set(messages.filter((m) => m.active && !m.draft).map((m) => String(m.id)));
  const reports = plays.filter((play) => !unread.has(play.id)).map((play) => ({
    play,
    result: playEffectiveness(play, messages, inputs.calls, inputs.hitsByTracker, { timeZone: opts.timeZone, weekStart: opts.weekStart, smartUnread: inputs.smartUnread }, { dealOf, statusOf, closedAtOf }),
    // A message switched off since the launch isn't heard on later calls: said, not hidden.
    switchedOff: play.trackerIds.filter((id) => !liveIds.has(id)).map((id) => ({ trackerId: id, name: nameOf.get(id) ?? "A message you can't see", at: byId.get(id)?.deactivated_at ?? null })),
    nameOf,
  }));
  return { reports, unread: plays.filter((p) => unread.has(p.id)).map((p) => p.id) };
}

const DAY_MS = 86_400_000;
type PlayCalls = { calls: AdoptionCall[]; hitsByTracker: Map<string, AdoptionHit[]> };

/**
 * The reads a set of plays needs: each play's [from, to) window, overlapping ones merged, in time order. A play whose
 * window is empty (it ended before it could start counting) needs no read. Exported for its tests.
 */
export function playWindows(spans: Array<{ id: string; from: number; to: number }>): Array<{ from: number; to: number; ids: string[] }> {
  const out: Array<{ from: number; to: number; ids: string[] }> = [];
  for (const s of spans.filter((x) => Number.isFinite(x.from) && x.to > x.from).sort((a, b) => a.from - b.from)) {
    const last = out[out.length - 1];
    if (last && s.from <= last.to) {
      last.to = Math.max(last.to, s.to);
      last.ids.push(s.id);
    } else out.push({ from: s.from, to: s.to, ids: [s.id] });
  }
  return out;
}
