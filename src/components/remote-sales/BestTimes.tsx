"use client";

import { BANDS, DAYS, MIN_CALLS, slotWords, type BestTimes as Data } from "@/lib/coach/remote/engage/bestTime";
import { countOf } from "@/lib/format/countOf";

/**
 * Best time to call (Gong gap C-ENG-21), under Engage analytics: when this team's logged calls connected, by day and
 * time in the company's zone, shaded by connect rate. A time is recommended only with MIN_CALLS calls behind it; a cell
 * with fewer shows its count but no shade, so a lucky single call never looks like a pattern.
 */
const shade = (rate: number) => (rate >= 0.6 ? "bg-brand/60" : rate >= 0.4 ? "bg-brand/35" : rate >= 0.2 ? "bg-brand/15" : "bg-brand/5");

export function BestTimes({ data, days }: { data: Data & { timeZone: string }; days: number }) {
  if (data.calls === 0) return <p className="text-[11px] text-muted">No call outcomes logged in the last {days} days, so there&apos;s no best time to call yet.</p>;
  const shownDays = DAYS.map((d, i) => i).filter((i) => i < 5 || data.cells.some((c) => c.day === i && c.calls > 0));
  return (
    <section aria-label="Best time to call" className="space-y-2 rounded-xl border border-default bg-surface p-3 text-xs">
      <p className="font-semibold text-primary">Best time to call</p>
      {data.best.length ? (
        <p className="text-secondary">
          Your calls connect most on{" "}
          {data.best.map((c, i) => (
            <span key={`${c.day}-${c.band}`}>
              {i > 0 ? (i === data.best.length - 1 ? " and " : ", ") : ""}
              <span className="font-semibold text-primary">{slotWords(c)}</span> ({Math.round(c.rate! * 100)}% of {c.calls})
            </span>
          ))}
          .
        </p>
      ) : (
        <p className="text-secondary">No time has {MIN_CALLS} or more calls with an outcome and a connection yet, so there&apos;s no recommendation — keep logging outcomes.</p>
      )}
      <div className="overflow-x-auto">
        <table className="min-w-[28rem] text-left">
          <thead className="text-[10px] uppercase tracking-wide text-muted">
            <tr>
              <th className="px-2 py-1 font-medium">Time</th>
              {shownDays.map((d) => <th key={d} className="px-2 py-1 text-center font-medium">{DAYS[d]}</th>)}
            </tr>
          </thead>
          <tbody>
            {BANDS.map((b, band) => (
              <tr key={b.label} className="border-t border-default">
                <td className="px-2 py-1 text-secondary">{b.label}</td>
                {shownDays.map((day) => {
                  const c = data.cells.find((x) => x.day === day && x.band === band)!;
                  const enough = c.calls >= MIN_CALLS && c.rate !== null;
                  return (
                    <td key={day} data-enough={enough ? "1" : "0"} className={`px-2 py-1 text-center tabular-nums ${enough ? shade(c.rate!) : ""}`} title={c.calls ? `${c.connected} of ${countOf(c.calls, "call")} connected${enough ? "" : ` — too few to judge (needs ${MIN_CALLS})`}` : "No calls"}>
                      {c.calls === 0 ? <span className="text-muted">—</span> : enough ? <span className="text-primary">{Math.round(c.rate! * 100)}%</span> : <span className="text-muted">{c.calls}</span>}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-[11px] text-muted">
        From {data.calls} call{data.calls === 1 ? "" : "s"} with an outcome in the last {days} days, by when the outcome was logged, in {data.timeZone}.
        {data.outside ? ` ${data.outside} outside 8am–8pm aren't in the grid.` : ""} A cell shows a rate from {MIN_CALLS} calls; below that, just the count.
      </p>
    </section>
  );
}
