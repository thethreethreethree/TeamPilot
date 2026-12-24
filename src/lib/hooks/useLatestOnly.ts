"use client";

import { useCallback, useRef } from "react";

/**
 * What a load returns when a newer load replaced it. A Try again that hands its promise to LoadFailedLine resolves to
 * this, so the line goes back to Try again instead of saying the read failed again (cross-exam 2026-12-24).
 */
export const SUPERSEDED = "superseded" as const;

/**
 * Keeps only the newest answer when a list reloads on a filter, a search box or a period picker.
 *
 * Call `begin()` at the start of a load; it returns `isLatest()`. Check it after every await and drop the answer
 * when a newer load has started. Without this, typing "acme" fires four searches and the slowest one, often "a",
 * can land last and replace the right results (audit 2026-12-15).
 */
export function useLatestOnly(): () => () => boolean {
  const seq = useRef(0);
  return useCallback(() => {
    const mine = ++seq.current;
    return () => mine === seq.current;
  }, []);
}
