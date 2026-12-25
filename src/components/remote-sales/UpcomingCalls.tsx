"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { CalendarClock } from "lucide-react";
import { addDays, weekStart, type Booked, type CalendarDay } from "@/lib/coach/remote/calendar";
import LoadFailedLine from "@/components/ui/LoadFailedLine";

/**
 * Upcoming calls on Recordings (Gong calls page "recorded, on-air and upcoming"; gap C-CI-87): the booked calls from
 * today through the end of next week — an open deal's next call date — read from the same calendar route the Pipeline
 * calendar uses, for the viewer ("mine") or a manager's team ("team"). Each opens its deal. In-progress calls are
 * already in the list below ("in progress"). A failed read says so; none booked says so.
 */
const localToday = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const dayLabel = (day: string) => new Date(`${day}T12:00:00`).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
const timeLabel = (t: string) => new Date(`2000-01-01T${t}:00`).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
type Row = Booked & { day: string };

export function UpcomingCalls({ team }: { team: boolean }) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [failed, setFailed] = useState(false);
  // Try again runs the read again (2026-12-24 sweep: this line said only to refresh the page).
  const [attempt, setAttempt] = useState(0);
  const [names, setNames] = useState<Map<string, string>>(new Map());

  useEffect(() => {
    let live = true;
    const today = localToday();
    const thisWeek = weekStart(today);
    const tz = String(new Date().getTimezoneOffset());
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const scope = team ? "team" : "mine";
    const read = (week: string) =>
      fetch(`/api/coach/remote/calendar?${new URLSearchParams({ week, scope, tz, zone })}`, { cache: "no-store" }).then(async (r) => {
        if (!r.ok) throw new Error(String(r.status));
        const j = (await r.json()) as { days?: CalendarDay[] };
        if (!Array.isArray(j.days)) throw new Error("bad shape");
        return j.days;
      });
    Promise.all([read(thisWeek), read(addDays(thisWeek, 7))])
      .then(([a, b]) => {
        if (!live) return;
        const all = [...a, ...b].filter((d) => d.day >= today).flatMap((d) => d.booked.map((x) => ({ ...x, day: d.day })));
        setRows(all);
      })
      .catch(() => live && setFailed(true));
    if (team) {
      fetch("/api/team")
        .then(async (r) => (r.ok ? ((await r.json()) as { members?: Array<{ id: string; full_name: string | null }> }) : null))
        .then((d) => live && d && setNames(new Map((d.members ?? []).map((m) => [m.id, m.full_name ?? "Unnamed teammate"]))))
        .catch(() => {});
    }
    return () => {
      live = false;
    };
  }, [team, attempt]);

  return (
    <section aria-label="Upcoming calls" className="rounded-xl border border-default bg-surface p-4">
      <h2 className="mb-2 flex items-center gap-1.5 text-sm font-semibold text-primary">
        <CalendarClock className="h-4 w-4 text-brand" aria-hidden /> Upcoming calls
      </h2>
      {failed ? (
        <LoadFailedLine onRetry={() => { setFailed(false); setAttempt((n) => n + 1); }} className="text-xs text-muted">Couldn&apos;t load the booked calls.</LoadFailedLine>
      ) : rows === null ? (
        <p className="text-xs text-muted">Loading…</p>
      ) : rows.length === 0 ? (
        <p className="text-xs text-secondary">No calls booked through next week. A deal&apos;s next call date on Pipeline puts it here.</p>
      ) : (
        <ul className="space-y-1">
          {rows.map((b) => (
            <li key={`${b.prospectId}-${b.day}`} className="text-xs">
              <Link href={`/dashboard/remote-sales/pipeline?p=${b.prospectId}`} className="text-brand hover:underline">{b.name ?? "Unnamed prospect"}</Link>
              <span className="text-muted">
                {" "}· {dayLabel(b.day)}
                {b.time ? ` ${timeLabel(b.time)}` : ""}
                {b.organization ? ` · ${b.organization}` : ""}
                {team && names.get(b.repId) ? ` · ${names.get(b.repId)}` : ""}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
