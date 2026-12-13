"use client";

import { accountCoverage, type CoverageInput } from "@/lib/coach/remote/revenue/accountCoverage";

/**
 * Account coverage (Gong gap C-DASH-15): of the accounts on screen (after the filters), how many we contacted in 90
 * days, have an open deal at, reach through more than one person, and have won. Computed from the list, so it follows
 * the filters and scope with no extra read.
 */
export function AccountCoverage({ rows, capped }: { rows: CoverageInput[]; capped?: boolean }) {
  const c = accountCoverage(rows);
  if (c.total === 0) return null;
  return (
    <section aria-label="Account coverage" className="rounded-xl border border-default bg-surface p-3 text-xs">
      <p className="font-semibold text-primary">
        Coverage of the {capped ? "first " : ""}{c.total} account{c.total === 1 ? "" : "s"} shown
      </p>
      <ul className="mt-2 grid gap-2 sm:grid-cols-2">
        {c.rows.map((r) => (
          <li key={r.key}>
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-secondary">{r.label}</span>
              <span className="tabular-nums text-primary">{r.count} of {c.total} · {r.pct}%</span>
            </div>
            <div className="mt-1 h-1.5 rounded bg-base" aria-hidden>
              <div className="h-1.5 rounded bg-emerald-500/60" style={{ width: `${r.pct}%` }} />
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
