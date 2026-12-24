"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { todayIso } from "@/lib/finance/dateRange";

/**
 * A date field that starts on the company's finance day (supervisor 2026-12-24). It shows the browser day at once and
 * moves to the company day when /api/finance/today answers, unless the person has already changed the field. A user
 * away from the company zone would otherwise start a day off from the day the ledger uses.
 *
 * One request per page, shared by every field (the AP page has a schedule date on each bill row). A failed read keeps
 * the browser day, which is what these fields showed before.
 */
const ISO = /^\d{4}-\d{2}-\d{2}$/;
let shared: { at: number; day: Promise<string | null> } | null = null;
// Short, so a page opened just after the company's midnight does not start on yesterday for long.
const FRESH_MS = 60_000;

export function fetchCompanyDay(): Promise<string | null> {
  if (shared && Date.now() - shared.at < FRESH_MS) return shared.day;
  const day = fetch("/api/finance/today")
    .then(async (r) => {
      if (!r.ok) {
        console.warn(`[finance] company day read failed: ${r.status}`);
        return null;
      }
      const j = (await r.json()) as { today?: unknown };
      return typeof j.today === "string" && ISO.test(j.today) ? j.today : null;
    })
    .catch((e: unknown) => {
      console.warn("[finance] company day read failed:", e);
      return null;
    });
  shared = { at: Date.now(), day };
  // A failed read is not kept, so the next field asks again.
  void day.then((d) => {
    if (d === null && shared?.day === day) shared = null;
  });
  return day;
}

/** For tests: forget the shared answer. */
export function resetCompanyDayCache(): void {
  shared = null;
}

export function useCompanyDayField(): [string, (value: string) => void] {
  const [value, setValue] = useState(todayIso);
  const touched = useRef(false);
  useEffect(() => {
    let live = true;
    void fetchCompanyDay().then((d) => {
      if (live && d && !touched.current) setValue(d);
    });
    return () => {
      live = false;
    };
  }, []);
  const set = useCallback((v: string) => {
    touched.current = true;
    setValue(v);
  }, []);
  return [value, set];
}

// How often an open page asks again, so a page left open past the company's midnight moves to the new day.
const REASK_MS = 10 * 60_000;

/**
 * The company's finance day for display logic (which delegation is live): the browser day until the server answers.
 * It asks again when the tab comes back into view and every ten minutes while open (supervisor 2026-12-24): a
 * Controls page left open overnight otherwise kept showing yesterday's delegations as live.
 */
export function useCompanyToday(): string {
  return useCompanyTodayAnswer().day;
}

/**
 * The same day, plus whether it is the server's answer yet (`answered` false while it is still the browser day). A page
 * that fixes a range on the day a button was pressed waits for the answer (cross-examination 2026-12-24).
 */
export function useCompanyTodayAnswer(): { day: string; answered: boolean } {
  const [day, setDay] = useState(todayIso);
  const [answered, setAnswered] = useState(false);
  useEffect(() => {
    let live = true;
    const ask = () => {
      void fetchCompanyDay().then((d) => {
        if (live && d) {
          setDay(d);
          setAnswered(true);
        }
      });
    };
    ask();
    const onVisible = () => {
      if (document.visibilityState === "visible") ask();
    };
    document.addEventListener("visibilitychange", onVisible);
    // A hidden tab waits: coming back into view asks anyway.
    const timer = window.setInterval(() => {
      if (document.visibilityState !== "hidden") ask();
    }, REASK_MS);
    return () => {
      live = false;
      document.removeEventListener("visibilitychange", onVisible);
      window.clearInterval(timer);
    };
  }, []);
  return { day, answered };
}
