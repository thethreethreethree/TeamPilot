"use client";

import { useCallback, useRef } from "react";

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
