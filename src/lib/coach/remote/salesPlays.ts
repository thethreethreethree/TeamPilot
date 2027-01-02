import { dealAdoption, listensBefore, listensTo, type AdoptionCall, type AdoptionHit, type TrackerScope } from "./adoption";
import { dayInZone, matchTracker, trackerListensSince, type KeywordTracker, type Segment } from "./trackers";

/**
 * Sales plays (gap C-AI-48, Gong Orchestrate "define, create, and launch consistent sales plays", 2027-01-02; 0619).
 * A play is a named set of tracked messages launched to everyone or to chosen reps for a run of days. Pure, so the
 * rules are tested: when a play is on, who it is for, which of its messages a rep has said so far on a live call, and
 * how often reps ran it (said every message) with what happened to the deals where they did.
 *
 * ONE COUNTING RULE (CLAUDE.md §2.2). A call counts for a play only when every one of its messages listens to that call,
 * by the same rule message adoption uses (adoption.ts listensTo: after the message went live, inside its dates, call
 * types and deal stages, and read when it's a smart message). A call one message can't hear could never "run the play",
 * so counting it as a miss would sink the rate for a reason no rep controls.
 *
 * A message switched off while the play runs (0621 deactivated_at; review round 75) is asked of the calls before that
 * moment only: the rep's live guide stops showing it then, so a later call is judged on the messages still on, which is
 * what the rep was asked to say. A call with none of the play's messages still on isn't counted.
 */
export const MAX_PLAY_MESSAGES = 6;

export type SalesPlay = {
  id: string;
  name: string;
  why: string | null;
  trackerIds: string[];
  /** null = everyone in the company. */
  repIds: string[] | null;
  /** The company's calendar days (as a tracker's dates). */
  startsOn: string;
  endsOn: string | null;
  createdAt: string;
  /** When a manager stopped it early; null when it runs to its end day. */
  stoppedAt: string | null;
};

export type PlayStatus = "upcoming" | "on" | "ended";

/** Where a play stands on `today` (YYYY-MM-DD in the company time zone). A stop ends it at once. */
export function playStatus(play: Pick<SalesPlay, "startsOn" | "endsOn" | "stoppedAt">, today: string): PlayStatus {
  if (play.stoppedAt) return "ended";
  if (today < play.startsOn) return "upcoming";
  if (play.endsOn && today > play.endsOn) return "ended";
  return "on";
}

/** Whether the play is aimed at this rep: everyone, or one of the reps it names. */
export function playIsFor(play: Pick<SalesPlay, "repIds">, repId: string): boolean {
  return play.repIds === null || play.repIds.includes(repId);
}

/**
 * Whether a call falls inside the play: by a rep it's for, on or after the moment it was launched (a rep couldn't run a
 * play they hadn't been given, even when its start day was earlier), inside its days, and before any stop.
 */
export function playCoversCall(play: SalesPlay, call: Pick<AdoptionCall, "repId" | "startedAt">, timeZone = "UTC"): boolean {
  const at = Date.parse(call.startedAt);
  if (!Number.isFinite(at)) return false;
  if (!playIsFor(play, call.repId)) return false;
  if (at < Date.parse(play.createdAt)) return false;
  if (play.stoppedAt && at >= Date.parse(play.stoppedAt)) return false;
  const day = dayInZone(at, timeZone);
  if (day < play.startsOn) return false;
  if (play.endsOn && day > play.endsOn) return false;
  return true;
}

/** A play's message as the live guide needs it: keyword messages tick themselves; a smart message can't be heard live. */
export type LiveMessage = { id: string; name: string; kind: "keyword" | "smart"; phrases: string[]; side: KeywordTracker["side"] };
export type LiveTurn = { speaker: string; text: string; pending?: boolean };

/**
 * Which of the play's keyword messages have been said so far on a live call, by the same whole-word matcher the call's
 * report uses (trackers.ts matchTracker) and on the side the message listens to. A message's time window is left out:
 * live lines carry no call time yet, and the guide is a reminder, not the count. The count is the call's report after
 * it's analyzed. A line still being heard (pending) is not yet said.
 */
export function liveMessagesSaid(messages: LiveMessage[], turns: LiveTurn[]): Set<string> {
  const segments: Segment[] = turns
    .filter((t) => !t.pending && t.text.trim())
    .map((t) => ({ speaker: t.speaker === "agent" || t.speaker === "rep" ? "rep" : t.speaker === "customer" ? "customer" : "unknown", startMs: null, text: t.text }));
  const said = new Set<string>();
  for (const m of messages) {
    if (m.kind !== "keyword" || !m.phrases.length) continue;
    try {
      if (matchTracker({ id: m.id, name: m.name, phrases: m.phrases, side: m.side }, segments).length) said.add(m.id);
    } catch {
      // A message whose phrases can't match (normalisePhrases refused them) never ticks; the report says the same.
    }
  }
  return said;
}

/** A play's message as the report needs it: what it listens to (adoption's scope) and from when. */
export type PlayMessage = {
  id: string;
  name: string;
  created_at: string;
  live_at?: string | null;
  starts_on?: string | null;
  ends_on?: string | null;
  channels?: string[] | null;
  stages?: string[] | null;
  kind?: string | null;
  /** 0621: when it was switched off; null while it's on (or when the moment wasn't kept). */
  deactivated_at?: string | null;
  /** False once switched off: with no deactivated_at, it was switched off before the moment was kept. */
  active?: boolean | null;
};

export type PlayEffectiveness = {
  /** Calls inside the play that every message still on when the call started listens to. */
  calls: number;
  /** Of those, calls where every message still on was said (on the call's current transcript version). */
  ran: number;
  rate: number | null;
  /** `calls`: the counted calls this message was asked of (all of them, unless it was switched off during the play). */
  messages: Array<{ trackerId: string; calls: number; said: number; rate: number | null }>;
  reps: Array<{ repId: string; calls: number; ran: number; rate: number | null }>;
  /** Deals with a counted call: how many had the play run on at least one, and the win rate of closed deals either way. */
  deals: ReturnType<typeof dealAdoption> | null;
};

const share = (n: number, d: number) => (d ? n / d : null);

/**
 * How often reps ran a play, message by message and rep by rep, and (with deal maps) what happened to the deals where
 * they did against where they didn't: dealAdoption's rule, counting a call before the deal closed. What happened
 * alongside the play, not proof the play won the deal.
 */
export function playEffectiveness(
  play: SalesPlay,
  messages: PlayMessage[],
  calls: AdoptionCall[],
  hitsByTracker: Map<string, AdoptionHit[]>,
  opts: { timeZone?: string | null; weekStart?: number | null; smartUnread?: ReadonlySet<string> | null } = {},
  deals?: { dealOf: Map<string, string>; statusOf: Map<string, string>; closedAtOf: Map<string, string> } | null,
): PlayEffectiveness {
  const timeZone = opts.timeZone ?? "UTC";
  const byId = new Map(messages.map((m) => [m.id, m]));
  const inPlay = play.trackerIds.map((id) => byId.get(id)).filter((m): m is PlayMessage => !!m);
  // A message missing from the read (switched off, or not readable) can't hear any call: the play counts no call.
  const allPresent = inPlay.length === play.trackerIds.length;
  const scopeOf = (m: PlayMessage): TrackerScope => ({
    starts_on: m.starts_on ?? null,
    ends_on: m.ends_on ?? null,
    channels: m.channels ?? null,
    stages: m.stages ?? null,
    timeZone,
    unread: m.kind === "smart" ? opts.smartUnread ?? null : null,
  });
  // The messages still on when the call started: the ones the rep was asked to say on it.
  const askedOf = (c: AdoptionCall) => inPlay.filter((m) => listensBefore(m.deactivated_at, c.startedAt));
  const counted = allPresent
    ? calls.filter((c) => {
        if (!playCoversCall(play, c, timeZone)) return false;
        const asked = askedOf(c);
        return asked.length > 0 && asked.every((m) => listensTo(Date.parse(trackerListensSince(m)), scopeOf(m), c));
      })
    : [];
  const heard = new Map(inPlay.map((m) => [m.id, new Set((hitsByTracker.get(m.id) ?? []).map((h) => `${h.sessionId}|${h.version}`))]));
  // Every message that listened to a call is matched on its current version: both scans re-read a repaired transcript
  // with the messages switched off after the call started (0621; review round 76), so a repair that removed the words
  // says "not said" here as the message's own adoption does. One switched off before its moment was kept (active false,
  // no deactivated_at) is never read again, so its hit on any version of the call stands (cross-exam round 75).
  const heardAny = new Map(inPlay.map((m) => [m.id, new Set((hitsByTracker.get(m.id) ?? []).map((h) => h.sessionId))]));
  const saidOn = (m: PlayMessage, c: AdoptionCall) =>
    m.active === false && !m.deactivated_at ? heardAny.get(m.id)!.has(c.sessionId) : heard.get(m.id)!.has(`${c.sessionId}|${c.version}`);
  const ranOn = (c: AdoptionCall) => askedOf(c).every((m) => saidOn(m, c));

  const byRep = new Map<string, { calls: number; ran: number }>();
  let ran = 0;
  for (const c of counted) {
    const r = byRep.get(c.repId) ?? { calls: 0, ran: 0 };
    r.calls += 1;
    if (ranOn(c)) {
      r.ran += 1;
      ran += 1;
    }
    byRep.set(c.repId, r);
  }
  const ranHits: AdoptionHit[] = counted.filter(ranOn).map((c) => ({ sessionId: c.sessionId, version: c.version }));
  return {
    calls: counted.length,
    ran,
    rate: share(ran, counted.length),
    messages: play.trackerIds.map((id) => {
      const m = byId.get(id);
      const of = m ? counted.filter((c) => listensBefore(m.deactivated_at, c.startedAt)) : [];
      const said = m ? of.filter((c) => saidOn(m, c)).length : 0;
      return { trackerId: id, calls: of.length, said, rate: share(said, of.length) };
    }),
    reps: [...byRep.entries()].map(([repId, v]) => ({ repId, ...v, rate: share(v.ran, v.calls) })).sort((a, b) => b.calls - a.calls || a.repId.localeCompare(b.repId)),
    // The counted calls already carry every rule, so the deal count takes them as they are (no second scope).
    deals: deals ? dealAdoption(new Date(0).toISOString(), counted, ranHits, {}, deals.dealOf, deals.statusOf, deals.closedAtOf) : null,
  };
}

/** Plain checks on a new play before it's written (the database checks them again). Returns the first problem. */
export function playProblem(p: { name: string; trackerIds: string[]; repIds: string[] | null; startsOn: string; endsOn: string | null }): string | null {
  if (!p.name.trim()) return "Name the play.";
  if (p.name.trim().length > 80) return "Keep the name to 80 characters.";
  if (!p.trackerIds.length) return "Pick at least one message for the play.";
  if (p.trackerIds.length > MAX_PLAY_MESSAGES) return `A play holds up to ${MAX_PLAY_MESSAGES} messages.`;
  if (new Set(p.trackerIds).size !== p.trackerIds.length) return "Each message can be in the play once.";
  if (p.repIds !== null && !p.repIds.length) return "Pick at least one rep, or give the play to everyone.";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(p.startsOn) || Number.isNaN(Date.parse(p.startsOn))) return "Pick the day the play starts.";
  if (p.endsOn !== null && (!/^\d{4}-\d{2}-\d{2}$/.test(p.endsOn) || Number.isNaN(Date.parse(p.endsOn)))) return "Pick a real end day, or leave it open.";
  if (p.endsOn !== null && p.endsOn < p.startsOn) return "The end day is before the start day.";
  return null;
}
