"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { answerMayHaveLanded } from "@/lib/http/fetchJson";
import { busyRunSentence, lostRunEndsAt, markLost, markStreamCutOff, startLostRun, stoppedRunLine } from "@/lib/http/lostAnswer";
import { SseRunCutOff } from "@/lib/http/sseRun";

/**
 * A paid AI run whose answer is never saved (sweep 2026-12-25): a draft, a battlecard, a detractor read, an accounts or
 * pipeline Ask. The on-demand agent's hold in AskCalls, for one button (or one question) per key, on the same helpers.
 *
 * A lost answer (no answer, a 2xx cut off, a gateway's error with no sentence) may mean the run is still going, and the
 * route's 409 busy answer says one is. Nothing is saved, so there is nothing to read back: the key is held (its button
 * off, the screen's role="status" line) until the route's maxDuration plus the margin has passed since the press
 * (lostRunEndsAt), then freed and said once (`freed`, the screen's role="alert" line). A 2xx cut off says the run
 * ended and released its claim, so it is freed and said at once. A 504 or 408 says the platform stopped the function,
 * which never reached its claim's release, so the key is held (`stopped`) until the claim's stale window has passed
 * since the press (claimStaleMs, plus the margin): freed sooner, the next press got the route's 409 "still being worked
 * on", which was false (review round 47). A stream cut off after it began (sseRunAnswer's SseRunCutOff) is held the same
 * way: the platform cutting it off at maxDuration also stops the function before it lets go (review round 48). A
 * refusal with a sentence is the screen's to say. A
 * second send for a key still waiting on its first answer, or held, sends nothing.
 */
// endsAt (review round 46): when the key is freed (ms since epoch), so a screen can say when its button comes back.
// stopped (review round 47): the platform stopped the run (504/408), and the server lets go of its claim at endsAt.
export type RunHold = { busy: boolean; endsAt?: number; stopped?: boolean };
export type PaidRun<T> =
  | { kind: "answer"; body: T }
  | { kind: "refused"; status: number; body: T | null }
  | { kind: "held" }
  | { kind: "skipped" };

export function usePaidRunHold(maxDurationS: number) {
  const [holds, setHolds] = useState<Record<string, RunHold>>({});
  const holdsRef = useRef<Record<string, RunHold>>({});
  const [freed, setFreed] = useState<string | null>(null);
  const pressing = useRef(new Set<string>());
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  useEffect(() => {
    const t = timers.current;
    return () => {
      for (const x of t.values()) clearTimeout(x);
      t.clear();
    };
  }, []);
  const send = useCallback(
    async <T,>(key: string, post: () => Promise<Response>): Promise<PaidRun<T>> => {
      const putHolds = (next: Record<string, RunHold>) => {
        holdsRef.current = next;
        setHolds(next);
      };
      if (pressing.current.has(key) || holdsRef.current[key]) return { kind: "skipped" };
      pressing.current.add(key);
      setFreed((f) => (f === key ? null : f));
      const run = startLostRun(maxDurationS);
      try {
        let res: Response | null = null;
        let body: T | null = null;
        let cutOff = false;
        try {
          res = await post();
          body = (await res.json().catch(() => null)) as T | null;
        } catch (err) {
          res = null;
          cutOff = err instanceof SseRunCutOff;
        }
        const busy = res ? busyRunSentence(res.status, body) : null;
        if (!res || (res.ok && !body) || (!res.ok && answerMayHaveLanded(res.status, body)) || busy) {
          const lost = busy ? run : cutOff ? markStreamCutOff(run) : markLost(run, res?.status ?? null);
          const timedOut = lost.timedOut === true;
          if (lost.stopped) {
            setFreed(key);
            return { kind: "held" };
          }
          const endsAt = lostRunEndsAt(lost);
          const wait = Math.max(0, endsAt - Date.now()) + 250;
          const hold: RunHold = timedOut ? { busy: false, endsAt: Date.now() + wait, stopped: true } : { busy: busy !== null, endsAt: Date.now() + wait };
          putHolds({ ...holdsRef.current, [key]: hold });
          clearTimeout(timers.current.get(key));
          timers.current.set(key, setTimeout(() => {
            timers.current.delete(key);
            const rest = { ...holdsRef.current };
            delete rest[key];
            putHolds(rest);
            setFreed(key);
          }, wait));
          return { kind: "held" };
        }
        if (!res.ok) return { kind: "refused", status: res.status, body };
        return { kind: "answer", body: body as T };
      } finally {
        pressing.current.delete(key);
      }
    },
    [maxDurationS],
  );

  return { send, holds, held: (key: string) => Boolean(holds[key]), freed };
}

/** The held line: a lost answer that may still be on its way, or the route's busy answer. `off` names what is held. */
export function heldRunLine(hold: RunHold, what: string, off = "the button stays off"): string {
  if (hold.stopped) return stoppedRunLine(what, off);
  return hold.busy
    ? `${what} is already being written, so ${off} until that run has had time to finish, and nothing is paid for twice.`
    : `${what} did not come back and may still be being written, so ${off} until that run has had time to finish, and nothing is paid for twice.`;
}

/** The freed line: the run has had time to finish, and nothing of it can be shown here because it isn't saved. */
export function freedRunLine(what: string): string {
  return `${what} did not come back here, and that run has had time to finish, and it isn't saved, so you can ask for it again.`;
}

/**
 * When a held button comes back, in words (review round 46): "in about a minute" when that is a minute or less away,
 * otherwise "by" the clock time, rounded up to the minute so it is never early.
 */
export function backAtWords(endsAt: number | undefined, now: number = Date.now()): string {
  if (endsAt === undefined || endsAt - now <= 60_000) return "in about a minute";
  const at = new Date(Math.ceil(endsAt / 60_000) * 60_000);
  return `by ${at.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}`;
}
