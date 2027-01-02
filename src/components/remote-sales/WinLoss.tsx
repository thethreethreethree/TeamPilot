"use client";

import { Fragment, useEffect, useState } from "react";
import LoadFailedLine from "@/components/ui/LoadFailedLine";
import { byCallCount, byContactCount, byDealSize, byDuration, byLabel, byMention, byPower, MIN_CLOSED, overallWinRate, powerOnDeal, winLossCsv, type Band } from "@/lib/coach/remote/winLoss";
import type { Rank } from "@/lib/coach/remote/revenue/rank";

/**
 * Win/loss on the Forecast tab (founder picker 2026-12-12 "Back, under Forecast": managers only, below the forecast
 * board; gaps C-DEAL-45 and C-DASH-10). The breakdown that sat in Pipeline → Sources until 2026-12-01 (69f5060 took
 * Sources off the screen), moved here whole, with two rows Gong shows: by rep and by lead source.
 */
export type WinLossDeal = {
  id: string;
  repId: string;
  name: string | null;
  status: "open" | "won" | "lost";
  amount: number | null;
  callCount: number;
  source: string | null;
  contacts?: number;
  createdAt: string;
  closedAt?: string | null;
  signals?: { contacts: Array<{ rank: Rank; lastOnCall: string | null }> };
};
const money = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 0 });

/**
 * Win/loss by how deals ran (F20.10, 2026-11-26; winLoss.ts): by how many calls a deal had and by its size, for the
 * pipeline in view. A rate needs MIN_CLOSED closed deals in its row; below that the row shows its counts only.
 */
export function WinLossBreakdown({ whose, prospects, onOpen, nameOf }: { whose: string; prospects: WinLossDeal[]; onOpen: (id: string) => void; nameOf: (id: string) => string | null }) {
  const ps = prospects.map((p) => ({
    id: p.id, status: p.status, amount: p.amount, callCount: p.callCount,
    // Revenue Phase 4 (Gong F20.10): contacts, power in the deal, time to close.
    contacts: p.contacts ?? 0, createdAt: p.createdAt, closedAt: p.closedAt ?? null, powerOnDeal: powerOnDeal(p.signals?.contacts),
  }));
  const all = overallWinRate(ps);
  // What was said on each closed deal's calls — read on demand, through the person's own access (mentions route).
  const [mentions, setMentions] = useState<{ mentions: Record<string, string[]>; withCalls: Set<string> | null; unread: Record<string, string[]> } | null | "failed">(null);
  // Try again shows Loading and reads once more (2026-12-24 sweep: the line had nothing to press).
  const [attempt, setAttempt] = useState(0);
  const hasClosed = all.won + all.lost > 0;
  // Refetch when the set of closed deals changes (a deal marked won or lost), not on every render.
  const closedKey = ps.filter((p) => p.status !== "open").map((p) => `${p.id}:${p.status}`).sort().join(",");
  useEffect(() => {
    if (!hasClosed) return;
    let live = true;
    fetch(`/api/coach/remote/prospects/mentions${whose === "mine" ? "" : `?repId=${encodeURIComponent(whose)}`}`)
      .then(async (r) => {
        if (!r.ok) throw new Error(String(r.status));
        const j = (await r.json()) as { mentions?: Record<string, string[]>; withCalls?: string[]; unread?: Record<string, string[]> };
        return { mentions: j.mentions ?? {}, withCalls: Array.isArray(j.withCalls) ? new Set(j.withCalls) : null, unread: j.unread && typeof j.unread === "object" ? j.unread : {} };
      })
      .then((m) => live && setMentions(m))
      .catch(() => live && setMentions("failed"));
    return () => {
      live = false;
    };
  }, [whose, hasClosed, closedKey, attempt]);
  // Each row opens its closed deals (F20.10); one open at a time.
  const [opened, setOpened] = useState<string | null>(null);
  const byId = new Map(prospects.map((p) => [p.id, p]));
  if (!hasClosed) return null;
  const sections = [
    // C-DASH-10: by rep (team views only; on your own pipeline it is one row) and by lead source (the old Sources view).
    ...(whose === "mine" ? [] : [{ breakdown: "By rep", rows: byLabel(prospects, (p) => nameOf(p.repId) ?? "A rep", "No rep") }]),
    { breakdown: "By lead source", rows: byLabel(prospects, (p) => p.source, "No source") },
    { breakdown: "By number of calls", rows: byCallCount(ps) },
    { breakdown: "By deal size", rows: byDealSize(ps, money) },
    { breakdown: "By contacts on the deal", rows: byContactCount(ps) },
    { breakdown: "By seniority on the deal", rows: byPower(ps) },
    { breakdown: "By time to close", rows: byDuration(ps) },
  ];
  const download = () => {
    const blob = new Blob([winLossCsv(sections)], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "win-loss.csv";
    a.click();
    URL.revokeObjectURL(url);
  };
  const dealsOf = (ids: string[]) => (
    <ul className="flex flex-wrap gap-1.5 py-1">
      {ids.map((id) => {
        const p = byId.get(id);
        return (
          <li key={id}>
            <button type="button" onClick={() => onOpen(id)} className="rounded-full border border-default px-2 py-0.5 text-[11px] text-primary hover:border-brand">
              {p?.name || "Unnamed deal"} · {p?.status === "won" ? "won" : "lost"}
            </button>
          </li>
        );
      })}
    </ul>
  );
  const table = (title: string, rows: Band[]) => (
    <div className="overflow-x-auto rounded-xl border border-default bg-surface" aria-label={title}>
      <table className="w-full text-left text-xs">
        <thead className="text-[10px] uppercase tracking-wide text-muted">
          <tr>
            <th className="px-3 py-2 font-medium">{title}</th>
            <th className="px-3 py-2 text-right font-medium">Won</th>
            <th className="px-3 py-2 text-right font-medium">Lost</th>
            <th className="px-3 py-2 text-right font-medium">Win rate</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const key = `${title}|${r.label}`;
            return (
              <Fragment key={r.label}>
                <tr className="border-t border-default">
                  <td className="px-3 py-2 text-primary">
                    <button type="button" aria-expanded={opened === key} onClick={() => setOpened(opened === key ? null : key)} className="text-left underline-offset-2 hover:underline">
                      {r.label}
                    </button>
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums text-secondary">{r.won}</td>
                  <td className="px-3 py-2 text-right tabular-nums text-secondary">{r.lost}</td>
                  <td className="px-3 py-2 text-right tabular-nums text-primary">{r.winRate === null ? <span className="text-muted">too few to read</span> : `${Math.round(r.winRate * 100)}%`}</td>
                </tr>
                {opened === key && (
                  <tr>
                    <td colSpan={4} className="px-3 pb-2">{dealsOf(r.ids)}</td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
  return (
    <div className="space-y-2 pt-2" aria-label="Win and loss by how deals ran">
      <p className="text-xs font-semibold text-primary">
        Win and loss by how deals ran · {all.won} won, {all.lost} lost{all.winRate !== null ? ` · ${Math.round(all.winRate * 100)}% overall` : ""}
      </p>
      {sections.map((x) => <Fragment key={x.breakdown}>{table(x.breakdown, x.rows)}</Fragment>)}
      <button type="button" onClick={download} className="rounded-lg border border-default px-2 py-1 text-[11px] text-secondary hover:text-primary">
        Download the math (CSV)
      </button>
      {mentions === "failed" ? (
        <LoadFailedLine
          onRetry={() => {
            setMentions(null);
            setAttempt((n) => n + 1);
          }}
          className="text-[11px] text-amber-700 dark:text-amber-300">
          Couldn&apos;t load what was said on these deals.
        </LoadFailedLine>
      ) : mentions === null ? (
        <p className="text-[11px] text-muted">Loading what was said on these deals…</p>
      ) : (
        (() => {
          const rows = byMention(ps, mentions.mentions, 5, mentions.withCalls ?? undefined, mentions.unread);
          if (rows.length === 0) return <p className="text-[11px] text-muted">No tracker was heard on these deals&apos; calls yet.</p>;
          const rate = (b: Band) => (b.winRate === null ? "too few to read" : `${Math.round(b.winRate * 100)}%`);
          return (
            <div className="overflow-x-auto rounded-xl border border-default bg-surface" aria-label="By what was said">
              <table className="w-full text-left text-xs">
                <thead className="text-[10px] uppercase tracking-wide text-muted">
                  <tr>
                    <th className="px-3 py-2 font-medium">Tracker heard on the deal&apos;s calls</th>
                    <th className="px-3 py-2 text-right font-medium">Mentioned</th>
                    <th className="px-3 py-2 text-right font-medium">Not mentioned</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.tracker} className="border-t border-default">
                      <td className="px-3 py-2 text-primary">{r.tracker}</td>
                      <td className="px-3 py-2 text-right tabular-nums text-secondary">{r.mentioned.won}–{r.mentioned.lost} · {rate(r.mentioned)}</td>
                      <td className="px-3 py-2 text-right tabular-nums text-secondary">{r.notMentioned.won}–{r.notMentioned.lost} · {rate(r.notMentioned)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        })()
      )}
      <p className="text-[11px] text-muted">
        Closed deals only. A rate shows once a row has {MIN_CLOSED} closed deals. Deal sizes are thirds of this pipeline&apos;s own closed deals.
        &ldquo;By what was said&rdquo; compares only deals with a call you can listen to.
      </p>
    </div>
  );
}
