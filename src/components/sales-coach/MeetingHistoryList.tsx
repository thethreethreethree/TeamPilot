"use client";

import { useEffect, useState } from "react";
import LoadFailedLine from "@/components/ui/LoadFailedLine";
import Link from "next/link";
import { formatInTimeZone } from "@/lib/datetime/format";

/**
 * MeetingHistoryList — the facilitator's recent meetings, each linking to its review (closes the "review a PAST
 * meeting, not just the just-ended one" reach). Fetches GET /api/coach/meeting-session. Renders nothing when
 * there are none, and a short line on a load failure — a supplementary list must never break the page it sits on. Theme tokens.
 */
// A meeting is listed on the viewer's day: `startedAt` is a UTC timestamp, and slicing its first ten characters
// listed an evening meeting in the Americas under tomorrow (review 2026-12-15).
type MeetingRow = { id: string; title: string | null; kind: string; startedAt: string; endedAt: string | null };

export function MeetingHistoryList() {
  const [rows, setRows] = useState<MeetingRow[] | null>(null);
  // A failed read used to hide the list, so someone with meetings saw none and no reason (review 2026-12-15).
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/coach/meeting-session");
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = (await res.json()) as { meetings: MeetingRow[] };
        if (!cancelled) setRows(Array.isArray(data.meetings) ? data.meetings : []);
      } catch {
        if (!cancelled) setFailed(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  if (failed)
    return (
      <LoadFailedLine
        onRetry={() => {
          setFailed(false);
          setAttempt((n) => n + 1);
        }}
      >
        Couldn&apos;t load your meetings.
      </LoadFailedLine>
    );
  if (!rows || rows.length === 0) return null;

  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-xs font-semibold uppercase tracking-wide text-muted">Your meetings</h2>
      <div className="flex flex-col gap-1.5">
        {rows.map((m) => (
          <Link
            key={m.id}
            href={`/dashboard/meeting-coach/${m.id}/review`}
            className="flex items-center justify-between gap-3 rounded-lg border border-default bg-surface px-3 py-2 hover:border-strong"
          >
            <span className="min-w-0 truncate text-sm text-primary">{m.title || "Untitled meeting"}</span>
            <span className="shrink-0 text-xs text-muted">
              <span className="capitalize">{m.kind}</span> · {formatInTimeZone(m.startedAt, undefined, "date")}
            </span>
          </Link>
        ))}
      </div>
    </section>
  );
}
