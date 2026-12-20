"use client";

import { change, quarterReview, WIN_RATE_MIN, type QuarterNumbers } from "@/lib/coach/remote/revenue/quarterReview";
import type { FDeal } from "@/lib/coach/remote/revenue/forecast";

/**
 * Quarter in review (Gong gap C-DASH-06): this quarter beside the one before and the same quarter a year ago, for a
 * leadership or board review, under the forecast board. Folded by default like the heat map above it. "Print for
 * leadership" prints this section alone on a white page (globals.css, html[data-print-only]), headed with the quarter's
 * target, Commit and Best case as the board shows them, so what goes into a deck is the board's own numbers.
 *
 * Rules are in quarterReview.ts. Changes are said with a sign and in words (up / down), never by colour alone, and
 * never coloured good or bad: a longer cycle or a smaller average deal is a fact for the reader to weigh.
 */
const money = (n: number) => new Intl.NumberFormat(undefined, { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(n);
const label = (p: string) => p.replace("-", " ");

type Line = { name: string; value: (q: QuarterNumbers) => string; num: (q: QuarterNumbers) => number | null; points?: boolean };
const LINES: Line[] = [
  { name: "Closed won", value: (q) => money(q.closedWon), num: (q) => q.closedWon },
  { name: "Deals won", value: (q) => String(q.wonCount), num: (q) => q.wonCount },
  { name: "Deals lost", value: (q) => String(q.lostCount), num: (q) => q.lostCount },
  { name: "Win rate", value: (q) => (q.winRate === null ? "—" : `${Math.round(q.winRate * 100)}%`), num: (q) => q.winRate, points: true },
  { name: "Average won deal", value: (q) => (q.avgWon === null ? "—" : money(q.avgWon)), num: (q) => q.avgWon },
  { name: "Sales cycle (median days)", value: (q) => (q.cycleDays === null ? "—" : String(Math.round(q.cycleDays))), num: (q) => q.cycleDays },
  { name: "Pipeline created", value: (q) => `${money(q.created)} (${q.createdCount})`, num: (q) => q.created },
];

function Delta({ now, before, points }: { now: number | null; before: number | null; points?: boolean }) {
  const c = change(now, before, points);
  if (c === null) return <span className="text-muted">—</span>;
  if (c === 0) return <span className="text-secondary">no change</span>;
  const unit = points ? " pts" : "%";
  return <span className="text-secondary">{c > 0 ? `up ${c}${unit}` : `down ${-c}${unit}`}</span>;
}

export function QuarterReview({
  deals,
  period,
  today,
  repId,
  scopeLabel,
  headline,
}: {
  deals: FDeal[];
  period: string;
  today: string;
  /** One rep's share of each deal; omitted for everyone in view. */
  repId?: string;
  scopeLabel: string;
  /** The board's own figures for the quarter, printed above the table. */
  headline: { target: number | null; commit: number | null; bestCase: number | null };
}) {
  const r = quarterReview(deals, period, today, repId);
  const any = [r.now, r.prev, r.yearAgo].some((q) => q.wonCount + q.lostCount + q.createdCount > 0);

  const print = () => {
    const root = document.documentElement;
    root.dataset.printOnly = "quarter-review";
    const done = () => {
      delete root.dataset.printOnly;
      window.removeEventListener("afterprint", done);
    };
    window.addEventListener("afterprint", done);
    window.print();
  };

  return (
    <details className="text-xs">
      <summary className="cursor-pointer text-[11px] font-semibold text-secondary">Quarter in review — for leadership</summary>
      <section aria-label="Quarter in review" data-print-target="quarter-review" className="mt-1 space-y-2">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <p className="text-[11px] text-secondary">
            <span className="font-semibold text-primary">{scopeLabel} · {label(period)}</span>
            {r.now.inProgress ? " (so far)" : ""} · Target {headline.target === null ? "not set" : money(headline.target)}
            {headline.target ? ` · ${Math.round((r.now.closedWon / headline.target) * 100)}% closed` : ""} · Commit{" "}
            {headline.commit === null ? "not submitted" : money(headline.commit)} · Best case {headline.bestCase === null ? "not submitted" : money(headline.bestCase)}
          </p>
          <button type="button" onClick={print} data-print="hide" className="rounded-lg border border-default px-2 py-1 text-[11px] text-secondary hover:text-primary">
            Print for leadership
          </button>
        </div>
        {!any ? (
          <p className="text-[11px] text-muted">No deals closed or opened in these three quarters yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[36rem] text-left">
              <thead className="text-[10px] uppercase tracking-wide text-muted">
                <tr>
                  <th className="px-2 py-1 font-medium" />
                  <th className="px-2 py-1 text-right font-medium">{label(r.now.period)}{r.now.inProgress ? " (so far)" : ""}</th>
                  <th className="px-2 py-1 text-right font-medium">{label(r.prev.period)}</th>
                  <th className="px-2 py-1 text-right font-medium">vs last quarter</th>
                  <th className="px-2 py-1 text-right font-medium">{label(r.yearAgo.period)}</th>
                  <th className="px-2 py-1 text-right font-medium">vs a year ago</th>
                </tr>
              </thead>
              <tbody>
                {LINES.map((l) => (
                  <tr key={l.name} className="border-t border-default">
                    <td className="px-2 py-1 text-primary">{l.name}</td>
                    <td className="px-2 py-1 text-right tabular-nums font-semibold text-primary">{l.value(r.now)}</td>
                    <td className="px-2 py-1 text-right tabular-nums text-primary">{l.value(r.prev)}</td>
                    <td className="px-2 py-1 text-right tabular-nums"><Delta now={l.num(r.now)} before={l.num(r.prev)} points={l.points} /></td>
                    <td className="px-2 py-1 text-right tabular-nums text-primary">{l.value(r.yearAgo)}</td>
                    <td className="px-2 py-1 text-right tabular-nums"><Delta now={l.num(r.now)} before={l.num(r.yearAgo)} points={l.points} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="text-[10px] text-muted">
          From the deals on this board{repId ? ", by this person's share of each" : ""}. Win rate is deals won ÷ deals won and lost that closed in the quarter, shown from {WIN_RATE_MIN} closed deals. Average won deal leaves out wins with no amount. Sales cycle is the median days from a won deal&apos;s opening to its close. A quarter still running is compared as it stands today.
        </p>
      </section>
    </details>
  );
}
