"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { publicStatus, type StatusPart } from "@/lib/status/publicStatus";

/**
 * Outage notice (Gong C-COM-12 2026-12-26): a signed-in person is told, at the top of the page they are on, when a part
 * of EloState they rely on is down, with a link to /status. It reads /api/health and branches on the status page's own
 * verdict (publicStatus, CLAUDE.md §2.2), so the two can never disagree. A part that is only not switched on is not an
 * outage and is not shown. A failed read shows nothing: it is most often this device's own connection, and the notice
 * only ever says what the check saw. Read on open, every five minutes while the tab is in view, and when the tab comes
 * back, never more than once in five minutes: the dashboard layout stays mounted across pages, so without the timer a
 * notice outlived the outage, and an outage that began mid-session was never shown (cross-exam round 55). It sits in
 * TopNotices, fixed above the full-window module shells, which covered it in the page flow (review round 55); Hide puts
 * it away until the list of parts that are down changes.
 */
export const OUTAGE_RECHECK_MS = 5 * 60_000;

export function outageLine(down: StatusPart[]): string {
  // The status page's own names, as written there; a semicolon between them, since a name can hold "and".
  return `Part of EloState is not working right now: ${down.map((p) => p.name).join("; ")}.`;
}

export function OutageNotice() {
  const [down, setDown] = useState<StatusPart[]>([]);
  const [hiddenFor, setHiddenFor] = useState<string | null>(null);
  const lastRef = useRef(0);
  useEffect(() => {
    let live = true;
    const check = () => {
      const now = Date.now();
      if (lastRef.current && now - lastRef.current < OUTAGE_RECHECK_MS) return;
      lastRef.current = now;
      fetch("/api/health", { cache: "no-store" })
        .then((r) => (r.ok || r.status === 503 ? r.json() : null))
        .catch(() => null)
        .then((j) => {
          if (!live) return;
          const s = publicStatus(j);
          // unknown (a failed read) clears the notice: it shows only what the latest check saw.
          const next = s.overall === "unknown" ? [] : s.parts.filter((p) => p.state === "down");
          setDown(next);
          // A read that saw everything working ends the outage that was hidden: the next one shows, even if it is the same
          // part again (cross-exam round 56). A failed read says nothing either way, so it keeps the Hide.
          if (s.overall !== "unknown" && next.length === 0) setHiddenFor(null);
        });
    };
    check();
    const onVisible = () => {
      if (document.visibilityState === "visible") check();
    };
    document.addEventListener("visibilitychange", onVisible);
    const timer = setInterval(onVisible, OUTAGE_RECHECK_MS);
    return () => {
      live = false;
      // A torn-down read never applies its answer, so it must not hold the five-minute gate shut for the next mount
      // (React's development double run threw the first answer away and then skipped the second read: review round 55).
      lastRef.current = 0;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);
  const key = down.map((p) => p.name).join("\n");
  if (down.length === 0 || hiddenFor === key) return null;
  return (
    <div role="status" className="flex flex-wrap items-center justify-center gap-x-2 border-b border-amber-500/40 bg-surface-raised px-4 py-1.5 text-center text-xs text-primary shadow-sm">
      <span>
        {outageLine(down)}{" "}
        <Link href="/status" className="font-medium text-brand underline underline-offset-2">
          See status
        </Link>
      </span>
      <button type="button" onClick={() => setHiddenFor(key)} className="text-secondary underline underline-offset-2 hover:text-primary">
        Hide
      </button>
    </div>
  );
}
