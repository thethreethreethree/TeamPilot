/**
 * What the team's calls cover (2026-11-25; Gong ledger F10.11 "Topic and tracker share per team"): over a period's
 * phone/video calls, the share of calls where each keyword/smart tracker fired, and the share whose AI read named each
 * topic. Counted the way Remote Sales Search counts them, so a share's link opens the calls it counted: a tracker
 * "fired" on a call when it has any hit row for it; a call's topics are its LATEST intel read's. Below MIN_CALLS calls
 * the shares are not given (a percentage of three calls says nothing — Gong's own floor is four). Pure.
 */
import { stageAllows, trackerAppliesTo } from "./trackers";
import { listensBefore } from "./adoption";

export const MIN_CALLS = 4;
const TOP_TOPICS = 10;

export type CoverageInput = {
  callIds: string[];
  /** Each call's start and channel (review 2026-11-26), so a tracker's share is over the calls it listens to. */
  /** `stageAtCall` (2026-12-08): the stage its deal was at when it started — read only when a tracker has stages (0420). */
  callInfo?: Map<string, { startedAt: string | null; channel: string | null; stageAtCall?: string | null }>;
  /** `deactivated_at` (0621): when it was switched off; its share is over the calls before that. */
  trackers: Array<{ id: string; name: string; active: boolean; starts_on?: string | null; ends_on?: string | null; channels?: string[] | null; stages?: string[] | null; timeZone?: string | null; deactivated_at?: string | null; unread?: ReadonlySet<string> | null }>;
  hits: Array<{ trackerId: string; sessionId: string }>;
  /** coach.session_intel_generated events, NEWEST FIRST (the first per call is its latest read). */
  intel: Array<{ subject: string | null; payload: unknown }>;
};
export type Share = { calls: number; share: number };
export type Coverage = {
  calls: number;
  enough: boolean;
  /** `of` = the calls this tracker listens to (its dates and call types); the share is over those. */
  /** enough: this tracker listens to at least MIN_CALLS of the period's calls (review 2026-11-26) — else no share is given. */
  trackers: Array<{ id: string; name: string; active: boolean; of: number; enough: boolean } & Share>;
  /**
   * Phase 23 (F10.11 time per topic): `timed` = the calls where this topic has a time (read since Phase 23, every line
   * timed); `avgMs` = its average time on those calls, null when none. `timedCalls` = calls whose latest read carries
   * topic times at all — older reads have none, and the screen says how many the minutes rest on.
   */
  topics: Array<{ topic: string; timed: number; avgMs: number | null } & Share>;
  timedCalls: number;
};

export function coverageShare(input: CoverageInput): Coverage {
  const calls = new Set(input.callIds);
  const n = calls.size;
  const enough = n >= MIN_CALLS;
  const share = (k: number) => (n ? k / n : 0);

  const firedOn = new Map<string, Set<string>>();
  for (const h of input.hits) {
    if (!calls.has(h.sessionId)) continue;
    const s = firedOn.get(h.trackerId) ?? new Set<string>();
    s.add(h.sessionId);
    firedOn.set(h.trackerId, s);
  }
  // Every active tracker is listed (0% is an answer); a retired one only if it fired in the period.
  const trackers = input.trackers
    .filter((t) => t.active || (firedOn.get(t.id)?.size ?? 0) > 0)
    .map((t) => {
      // A tracker's share is over the calls it listens to (review 2026-11-26): a video-only or dated tracker could never
      // fire on the others, so counting them understated it — the same rule adoption uses (trackerAppliesTo, §2.2).
      // Its deal stages too (0420; 2026-12-08): a staged tracker never listens to a call at another stage.
      // A switched-off one (0621, review round 75) only over the calls before it went off: it heard none after.
      // A smart tracker never listened to a call its read didn't cover (`unread`: unreadFor, 0561/0627; supervisor round
      // 81): counted, that call read as "without it" here and in the talk tips built on these shares.
      const dated = !!(t.starts_on || t.ends_on || t.channels?.length || t.stages?.length || t.deactivated_at) && input.callInfo;
      const scoped = dated || !!t.unread?.size;
      const listens = (id: string) => {
        if (t.unread?.has(id)) return false;
        if (!dated) return true;
        const c = input.callInfo!.get(id);
        return listensBefore(t.deactivated_at, c?.startedAt ?? null) && trackerAppliesTo(t, c?.startedAt ?? null, c?.channel ?? null) && stageAllows(t, c?.stageAtCall);
      };
      const of = scoped ? [...calls].filter(listens).length : n;
      const k = scoped ? [...(firedOn.get(t.id) ?? [])].filter(listens).length : firedOn.get(t.id)?.size ?? 0;
      return { id: t.id, name: t.name, active: t.active, calls: k, of, enough: of >= MIN_CALLS, share: of ? k / of : 0 };
    })
    .sort((a, b) => b.calls - a.calls || a.name.localeCompare(b.name));

  const seen = new Set<string>();
  const topicCalls = new Map<string, { label: string; ids: Set<string>; ms: number[] }>();
  let timedCalls = 0;
  for (const e of input.intel) {
    const id = typeof e.subject === "string" && e.subject.startsWith("sales_session:") ? e.subject.slice("sales_session:".length) : null;
    if (!id || !calls.has(id) || seen.has(id)) continue;
    seen.add(id);
    const intel = (e.payload as { intel?: { topics?: unknown; topicTime?: unknown } } | null)?.intel;
    const topics = intel?.topics;
    if (!Array.isArray(topics)) continue;
    // The call's topic times (the same read): one per topic, its ms counted only when a number.
    const timeOf = new Map<string, number>();
    if (Array.isArray(intel?.topicTime)) {
      timedCalls += 1;
      for (const x of intel.topicTime as Array<{ topic?: unknown; ms?: unknown }>) {
        if (typeof x?.topic === "string" && typeof x.ms === "number" && Number.isFinite(x.ms) && x.ms >= 0) timeOf.set(x.topic.trim().toLowerCase(), x.ms);
      }
    }
    for (const t of topics) {
      if (typeof t !== "string" || !t.trim()) continue;
      const key = t.trim().toLowerCase();
      const entry = topicCalls.get(key) ?? { label: t.trim(), ids: new Set<string>(), ms: [] };
      if (!entry.ids.has(id) && timeOf.has(key)) entry.ms.push(timeOf.get(key)!);
      entry.ids.add(id);
      topicCalls.set(key, entry);
    }
  }
  const topics = [...topicCalls.values()]
    .map((e) => ({ topic: e.label, calls: e.ids.size, share: share(e.ids.size), timed: e.ms.length, avgMs: e.ms.length ? e.ms.reduce((a, b) => a + b, 0) / e.ms.length : null }))
    .sort((a, b) => b.calls - a.calls || a.topic.localeCompare(b.topic))
    .slice(0, TOP_TOPICS);

  return { calls: n, enough, trackers, topics, timedCalls };
}
