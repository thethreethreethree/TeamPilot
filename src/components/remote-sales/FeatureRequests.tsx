"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Lightbulb } from "lucide-react";
import type { RequestGroup } from "@/lib/coach/remote/featureRequests";
import { Collapsible } from "@/components/ui/Collapsible";
import { SuggestedRequests } from "./SuggestedRequests";
import LoadFailedLine from "@/components/ui/LoadFailedLine";

/**
 * Feature requests from calls (0488; Gong gap C-CI-81), on the Market page: what reps flagged as customers' asks,
 * grouped by the words they wrote, most calls first, each with the moments to play. Only calls the reader can open.
 * C-CS-06: "Possible requests not flagged yet" (folded) lists customer lines that read like an ask, to file in a person's
 * own words; filing one refreshes this list in place, without blanking it.
 */
type Data = { available: boolean; days?: number; groups?: RequestGroup[]; erased?: number };

export function FeatureRequests() {
  const [days, setDays] = useState<90 | 365>(90);
  const [d, setD] = useState<Data | null>(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const shownDays = useRef<number | null>(null);
  useEffect(() => {
    let live = true;
    // A new period starts from loading; a refresh after filing keeps the list on screen until the new one arrives.
    if (shownDays.current !== days) setD(null);
    shownDays.current = days;
    setFailed(false);
    fetch(`/api/coach/remote/feature-requests?days=${days}`, { cache: "no-store" })
      .then(async (r) => {
        if (!r.ok) throw new Error(String(r.status));
        const j = (await r.json()) as Data;
        if (typeof j?.available !== "boolean" || (j.available && !Array.isArray(j.groups))) throw new Error("shape");
        if (live) setD(j);
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [days, tick]);
  // A failed read offers a way back: Try again, and after a failed switch to a year, the 90 days that did load. Before,
  // the alert replaced the whole panel, buttons included, so only reloading the page brought it back.
  // Only a failed FIRST read (or a new period's) replaces the panel. A refresh after filing that fails keeps it, with a
  // notice: replacing it unmounted the suggestions below, so a filing with no answer lost its "may have gone through" line
  // and the typed title, and the person was invited to file it twice (cross-exam round 27).
  if (failed && !d)
    return (
      <div role="alert" className="flex flex-wrap items-center gap-2 text-xs text-secondary">
        <span>Couldn&apos;t load feature requests.</span>
        <button type="button" onClick={() => setTick((n) => n + 1)} className="rounded-lg border border-default px-2 py-0.5 text-primary hover:bg-surface-raised">
          Try again
        </button>
        {days !== 90 && (
          <button type="button" onClick={() => setDays(90)} className="rounded-lg border border-default px-2 py-0.5 text-primary hover:bg-surface-raised">
            Show 90 days
          </button>
        )}
      </div>
    );
  if (!d || !d.available) return null;
  const groups = d.groups ?? [];
  return (
    <section aria-label="Feature requests from calls" className="space-y-2 rounded-xl border border-default bg-surface p-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 font-semibold text-primary"><Lightbulb className="h-4 w-4 text-brand" aria-hidden /> Feature requests from calls</p>
        <div role="group" aria-label="Feature request period" className="inline-flex flex-wrap overflow-hidden rounded-lg border border-default">
          {([90, 365] as const).map((n) => (
            <button key={n} type="button" aria-pressed={days === n} onClick={() => setDays(n)} className={`px-2 py-0.5 ${days === n ? "bg-brand/15 font-semibold text-primary" : "text-secondary hover:text-primary"}`}>{n === 90 ? "90 days" : "A year"}</button>
          ))}
        </div>
      </div>
      {failed && (
        <LoadFailedLine onRetry={() => setTick((n) => n + 1)} className="text-amber-700 dark:text-amber-300">
          The last refresh did not finish. What is shown is from the last load and may be out of date.
        </LoadFailedLine>
      )}
      {groups.length === 0 ? (
        <p className="text-secondary">None flagged yet. On a call&apos;s transcript, the bulb on a customer&apos;s line files what they asked for.</p>
      ) : (
        <ul className="space-y-1">
          {groups.map((g) => (
            <li key={g.title.toLowerCase()} className="rounded-lg border border-default p-2">
              <button type="button" aria-expanded={open === g.title} onClick={() => setOpen(open === g.title ? null : g.title)} className="flex w-full flex-wrap items-center gap-2 text-left">
                <span className="font-semibold text-primary">{g.title}</span>
                <span className="tabular-nums text-muted">{g.calls} call{g.calls === 1 ? "" : "s"}{g.count > g.calls ? ` · ${g.count} times` : ""}</span>
              </button>
              {open === g.title && (
                <ul className="mt-1 space-y-0.5">
                  {g.moments.map((m, k) => (
                    // Two people can flag the same line with the same words: the position keeps keys unique.
                    <li key={`${m.sessionId}-${m.seq}-${k}`}>
                      <Link href={`/dashboard/remote-sales/calls/${m.sessionId}${m.atMs !== null ? `?t=${Math.floor(m.atMs / 1000)}` : ""}`} className="text-brand hover:underline">
                        Flagged {new Date(m.createdAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })}{m.atMs !== null ? ` at ${Math.floor(m.atMs / 60000)}:${String(Math.floor((m.atMs / 1000) % 60)).padStart(2, "0")}` : ""}
                      </Link>
                    </li>
                  ))}
                  {g.count > g.moments.length && <li className="text-muted">The newest {g.moments.length} shown.</li>}
                </ul>
              )}
            </li>
          ))}
        </ul>
      )}
      <Collapsible label="Possible requests not flagged yet">
        <div className="mt-1">
          <SuggestedRequests days={days} onFiled={() => setTick((n) => n + 1)} />
        </div>
      </Collapsible>
      <p className="text-[11px] text-muted">
        Grouped by the words reps wrote (case and spaces ignored) — nothing is merged by AI. Only calls you can open are counted.{d.erased ? ` ${d.erased} erased on a customer's request.` : ""}
      </p>
    </section>
  );
}
