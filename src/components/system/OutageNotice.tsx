"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { publicStatus, type StatusPart } from "@/lib/status/publicStatus";

/**
 * Outage notice (Gong C-COM-12 2026-12-26): a signed-in person is told, at the top of the page they are on, when a part
 * of EloState they rely on is down, with a link to /status. It reads /api/health and branches on the status page's own
 * verdict (publicStatus, CLAUDE.md §2.2), so the two can never disagree. A part that is only not switched on is not an
 * outage and is not shown. A failed read shows nothing: it is most often this device's own connection, and the notice
 * only ever says what the check saw. Read on open and again when the tab comes back, at most every five minutes.
 */
export const OUTAGE_RECHECK_MS = 5 * 60_000;

export function outageLine(down: StatusPart[]): string {
  // The status page's own names, as written there; a semicolon between them, since a name can hold "and".
  return `Part of EloState is not working right now: ${down.map((p) => p.name).join("; ")}.`;
}

export function OutageNotice() {
  const [down, setDown] = useState<StatusPart[]>([]);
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
          setDown(s.overall === "unknown" ? [] : s.parts.filter((p) => p.state === "down"));
        });
    };
    check();
    const onVisible = () => {
      if (document.visibilityState === "visible") check();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      live = false;
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);
  if (down.length === 0) return null;
  return (
    <div role="status" className="border-b border-amber-500/40 bg-amber-500/10 px-4 py-1.5 text-center text-xs text-primary">
      {outageLine(down)}{" "}
      <Link href="/status" className="font-medium text-brand underline underline-offset-2">
        See status
      </Link>
    </div>
  );
}
