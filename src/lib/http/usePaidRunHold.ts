"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { answerMayHaveLanded } from "@/lib/http/fetchJson";
import { busyRunSentence, lostRunEndsAt, markLost, startLostRun } from "@/lib/http/lostAnswer";

/**
 * A paid AI run whose answer is never saved (sweep 2026-12-25): a draft, a battlecard, a detractor read, an accounts or
 * pipeline Ask. The on-demand agent's hold in AskCalls, for one button (or one question) per key, on the same helpers.
 *
 * A lost answer (no answer, a 2xx cut off, a gateway's error with no sentence) may mean the run is still going, and the
 * route's 409 busy answer says one is. Nothing is saved, so there is nothing to read back: the key is held (its button
 * off, the screen's role="status" line) until the route's maxDuration plus the margin has passed since the press
 * (lostRunEndsAt), then freed and said once (`freed`, the screen's role="alert" line). A loss that says the run has
 * ended (a 2xx cut off, a 504 or 408) is freed and said at once. A refusal with a sentence is the screen's to say. A
 * second send for a key still waiting on its first answer, or held, sends nothing.
 */
// endsAt (review round 46): when the key is freed (ms since epoch), so a screen can say when its button comes back.
export type RunHold = { busy: boolean; endsAt?: number };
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
        try {
          res = await post();
          body = (await res.json().catch(() => null)) as T | null;
        } catch {
          res = null;
        }
        const busy = res ? busyRunSentence(res.status, body) : null;
        if (!res || (res.ok && !body) || (!res.ok && answerMayHaveLanded(res.status, body)) || busy) {
          const lost = busy ? run : markLost(run, res?.status ?? null);
          if (lost.stopped) {
            setFreed(key);
            return { kind: "held" };
          }
          const wait = Math.max(0, lostRunEndsAt(lost) - Date.now()) + 250;
          putHolds({ ...holdsRef.current, [key]: { busy: busy !== null, endsAt: Date.now() + wait } });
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
