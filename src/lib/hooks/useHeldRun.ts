"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { BUSY_RUN_LINE, LOST_MARGIN_MS, lostVerdict, markLost, startLostRun, type LostRun } from "@/lib/http/lostAnswer";
import { keepRun, readHold, runOfHold } from "@/lib/http/heldRunStore";

/**
 * A paid AI run that is never stored, whose answer was lost (sweep 2026-12-25): no answer came, a gateway answered with
 * no sentence, or the route said another press's run is still going (409 `building`). Nothing saved can be read back, so
 * the paid button is held until the route's maxDuration plus LOST_MARGIN_MS has passed since the press, then freed with
 * one plain sentence (`freedLine`). While held, a running hold checks itself at that moment and offers Check again; a
 * 2xx cut off (the function answered) frees it at once. A 504 or 408 (the platform stopped it, review round 48) is held
 * until its claim goes stale, and `held.run.timedOut` tells the panel to say so with stoppedRunLine.
 *
 * `read` (optional) is a free read the panel already makes. A hold is only freed after a read that worked: a failed one
 * keeps the button held behind a Try again that only reads (the panel shows LoadFailedLine, which adds "It still did
 * not load." on a second failure).
 * A run that is saved (sweep 2026-12-26) has `read` answer "new" when the read shows a copy made since the press: the
 * panel shows it, and the hold ends with no freed line.
 *
 * `store` (review round 49): the hold is also kept in this tab (heldRunStore) under the screen's scope and the record's
 * key, and comes back on the next mount with its press time and its end, so a reload inside it neither frees the button
 * nor lets a press meet the server's claim and call a stopped run "already being written". `read` is given the held run,
 * so a read after a reload judges the saved copy against the real press.
 */
export type HeldRun = { run: LostRun; state: "running" | "failed"; busy: string | null };

export function useHeldRun(opts: { maxDurationS: number; freedLine: string; read?: (run: LostRun) => Promise<boolean | "new">; store?: { scope: string; key: string } }) {
  const { maxDurationS, freedLine, read } = opts;
  const scope = opts.store?.scope;
  const storeKey = opts.store?.key;
  const [held, setHeld] = useState<HeldRun | null>(null);
  const [freed, setFreed] = useState<string | null>(null);
  const heldRef = useRef<HeldRun | null>(null);
  const readRef = useRef(read);
  useEffect(() => {
    readRef.current = read;
  }, [read]);
  const put = useCallback((h: HeldRun | null) => {
    heldRef.current = h;
    setHeld(h);
    if (scope && storeKey) keepRun(scope, storeKey, h ? h.run : null, h?.busy != null);
  }, [scope, storeKey]);
  // A reload inside a hold: it comes back running, and is judged when its time is up or on Check again.
  useEffect(() => {
    if (!scope || !storeKey || heldRef.current) return;
    const kept = readHold(scope, storeKey);
    if (kept) put({ run: runOfHold(kept), state: "running", busy: kept.busy ? BUSY_RUN_LINE : null });
  }, [scope, storeKey, put]);

  /** Judge the hold against the clock, after a read when the panel has one. */
  const settle = useCallback(async (): Promise<void> => {
    const h = heldRef.current;
    if (!h) return;
    const ok = readRef.current ? await readRef.current(h.run) : true;
    if (heldRef.current !== h) return;
    if (ok === "new") {
      put(null);
      setFreed(null);
      return;
    }
    const v = lostVerdict(ok ? "none" : "failed", h.run);
    if (v === "none") {
      put(null);
      setFreed(freedLine);
    } else put({ ...h, state: v === "failed" ? "failed" : "running" });
  }, [freedLine, put]);

  // A running hold checks itself when the route's time from the press is up, so the button is freed then.
  useEffect(() => {
    if (!held || held.state !== "running") return;
    const wait = held.run.pressedAt + held.run.budgetMs + LOST_MARGIN_MS - Date.now() + 50;
    const t = setTimeout(() => void settle(), Math.max(0, wait));
    return () => clearTimeout(t);
  }, [held, settle]);

  /** At the press: clears the last freed line and starts the clock. */
  const start = useCallback((): LostRun => {
    setFreed(null);
    return startLostRun(maxDurationS);
  }, [maxDurationS]);

  /** The answer was lost (`status`: what came back, null for none) or another run holds it (`busy`: the route's line). */
  const lose = useCallback(
    async (run: LostRun, status: number | null, busy: string | null) => {
      put({ run: busy ? run : markLost(run, status), state: "running", busy });
      await settle();
    },
    [put, settle],
  );

  return { held, freed, start, lose, settle };
}
