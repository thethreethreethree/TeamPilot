"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Loader2, Phone, Video } from "lucide-react";
import { OutcomeBadge } from "@/components/sales-coach/OutcomeBadge";
import { StageChips } from "@/components/sales-coach/StageChips";
import { conversationDurationSeconds } from "@/lib/coach/conversationDuration";
import { UpcomingCalls } from "./UpcomingCalls";
import { Collapsible } from "@/components/ui/Collapsible";
import LoadFailedLine from "@/components/ui/LoadFailedLine";
import { localWeekStartMs } from "@/lib/coach/remote/calendar";

/**
 * The list of phone and video calls (moved out of RemoteCallsHome, founder edits 2026-11-30, E5): in Macro Mode it is
 * its own tab, Recordings — "Calls section should only be for the action of calling" — and with Macro Mode off it
 * stays under Start a call on Calls, as before. Reads /api/coach/sales-session/list?context=remote: a rep sees their own
 * calls, a manager their team. `onRows` lets Calls' at-a-glance tiles count the same rows (one read, not two).
 */
export type CallRow = {
  id: string;
  clientLabel: string | null;
  context: "phone" | "video" | "in_person";
  status: "active" | "ended" | "reviewed";
  startedAt: string;
  endedAt: string | null;
  audioDurationSeconds: number | null;
  outcome: string | null;
  agentName: string | null;
};

/** Rounded once, then split: rounding only the seconds turned 299.6 s into "4:60" (review 2026-12-21). */
export const mmss = (s: number | null) => {
  if (s == null) return "—";
  const t = Math.max(0, Math.round(s));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`;
};

/**
 * `foldExtras` (Coaching mode edits PDF, 2026-12-20: "copy the exact recording tab from Action MODE and put it into
 * COACHING MODE"): the list reads as Action's, and the counts and upcoming calls Coaching had are kept, folded under one
 * closed row above it rather than deleted.
 */
export function RemoteCallsList({ heading = "Calls", onRows, tiles = false, upcoming = false, foldExtras = false }: { heading?: string; onRows?: (rows: CallRow[]) => void; tiles?: boolean; upcoming?: boolean; foldExtras?: boolean }) {
  const [rows, setRows] = useState<CallRow[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [isManager, setIsManager] = useState(false);
  // The list route returns the newest 300 and says when more exist (review 2026-12-15): the counts and the list say so
  // rather than read 300 as the total.
  const [truncated, setTruncated] = useState(false);
  // Try again bumps this to read the list again.
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    fetch("/api/coach/sales-session/list?context=remote", { cache: "no-store" })
      .then(async (r) => {
        if (!r.ok) throw new Error(String(r.status));
        const j = (await r.json()) as { sessions?: CallRow[]; isManager?: boolean; degraded?: boolean; truncated?: boolean };
        if (!live) return;
        if (j.degraded || !j.sessions) throw new Error("degraded");
        setRows(j.sessions);
        setIsManager(!!j.isManager);
        setTruncated(j.truncated === true);
        onRows?.(j.sessions);
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
    // onRows is a callback from the parent; the list loads once, and again on Try again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt]);

  // The at-a-glance counts (founder edits 2026-12-01 M1: with the list on Recordings), from the same rows.
  // "This week" is the calendar week from Monday, as the pipeline's "What changed this week" (review 2026-12-15: it was the
  // last seven days, so the two screens disagreed about a call made last Sunday).
  const weekFrom = localWeekStartMs();
  // A count over a cut list is "at least": the total and the outcomes always; this week only if the cut falls inside it.
  const oldest = rows && rows.length ? Date.parse(rows[rows.length - 1]!.startedAt) : null;
  const atLeast = (n: number, cut: boolean) => (cut ? `${n}+` : n);
  const glance = [
    { k: "Remote calls", v: rows ? atLeast(rows.length, truncated) : "—" },
    { k: "This week", v: rows ? atLeast(rows.filter((r) => Date.parse(r.startedAt) >= weekFrom).length, truncated && oldest !== null && oldest >= weekFrom) : "—" },
    { k: "With an outcome", v: rows ? atLeast(rows.filter((r) => r.outcome).length, truncated) : "—" },
  ];

  const extras = (
    <>
      {tiles && (
        <section className="grid grid-cols-1 gap-3 sm:grid-cols-3" aria-label="Remote calls at a glance">
          {glance.map((t) => (
            <div key={t.k} className="rounded-xl border border-default bg-surface p-4">
              <p className="text-[11px] uppercase tracking-wider text-muted">{t.k}</p>
              <p className="mt-1 text-2xl font-semibold tabular-nums text-primary">{t.v}</p>
            </div>
          ))}
        </section>
      )}
      {/* C-CI-87: booked calls above the recorded ones; waits for the list so a manager reads the team's, not their own. */}
      {upcoming && (rows !== null || failed) && <UpcomingCalls team={isManager} />}
    </>
  );

  return (
    <div className="space-y-6">
      {foldExtras && (tiles || upcoming) ? <Collapsible label="Counts and upcoming calls">{extras}</Collapsible> : extras}
      <section aria-label="Remote calls">
        <h2 className="mb-2 text-sm font-semibold text-primary">{heading}</h2>
        {failed ? (
          <LoadFailedLine onRetry={() => { setFailed(false); setAttempt((n) => n + 1); }} className="justify-center rounded-xl border border-default bg-surface p-6 text-xs text-muted">
            Couldn&apos;t load your calls.
          </LoadFailedLine>
        ) : rows === null ? (
          <p className="flex items-center justify-center gap-2 p-6 text-xs text-muted">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Loading calls…
          </p>
        ) : rows.length === 0 ? (
          <p className="rounded-xl border border-default bg-surface p-6 text-center text-xs text-secondary">
            No phone or video calls yet. Start one on Calls, then record it live or upload the recording on its page.
          </p>
        ) : (
          <ul className="space-y-2">
            {rows.map((r) => (
              <li key={r.id}>
                <Link href={`/dashboard/remote-sales/calls/${r.id}`} className="flex flex-col gap-2 rounded-xl border border-default bg-surface p-4 hover:border-brand sm:flex-row sm:items-center">
                  <span className="flex min-w-0 flex-1 items-center gap-3">
                    <span className="shrink-0 text-muted">
                      {r.context === "phone" ? <Phone className="h-4 w-4" aria-label="Phone" /> : <Video className="h-4 w-4" aria-label="Video" />}
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate text-sm text-primary">{r.clientLabel ?? "Untitled call"}</span>
                      <span className="block text-[11px] text-muted">
                        {new Date(r.startedAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })} ·{" "}
                        {mmss(conversationDurationSeconds(r.audioDurationSeconds, r.startedAt, r.endedAt))}
                        {isManager && r.agentName ? ` · ${r.agentName}` : ""}
                        {r.outcome ? " · " : r.status === "active" ? " · in progress" : " · no outcome yet"}
                        {r.outcome && <OutcomeBadge outcome={r.outcome} />}
                      </span>
                    </span>
                  </span>
                  <span className="sm:shrink-0">
                    <StageChips sessionId={r.id} />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
        {rows && rows.length > 0 && truncated && (
          <p className="mt-2 text-[11px] text-muted">Showing the newest {rows.length} calls; older ones are not listed here.</p>
        )}
      </section>
    </div>
  );
}
