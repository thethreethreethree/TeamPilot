"use client";

import { useEffect, useState } from "react";
import LoadFailedLine from "@/components/ui/LoadFailedLine";
import type { Whitespace } from "@/lib/coach/remote/revenue/whitespace";

/**
 * Whitespace on an account (Gong gap C-ACCT-22): which of the company's own product lines it has bought, has open,
 * tried and lost, or was never offered. The product lines are the ones set on deals; nothing here is invented.
 */
const ROWS: Array<{ key: "bought" | "open" | "tried" | "untried"; word: string; tone: string }> = [
  { key: "untried", word: "Not yet offered", tone: "border-brand/40 bg-brand/10 text-primary" },
  { key: "open", word: "Open", tone: "border-default text-primary" },
  { key: "bought", word: "Bought", tone: "border-emerald-500/40 text-emerald-700 dark:text-emerald-300" },
  { key: "tried", word: "Tried, lost", tone: "border-default text-muted" },
];

export function AccountWhitespace({ accountId }: { accountId: string }) {
  const [w, setW] = useState<Whitespace | null>(null);
  const [failed, setFailed] = useState(false);
  // Try again reads once more; it says Loading while it reads (2026-12-24 sweep: the line had no way back).
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    fetch(`/api/coach/remote/accounts/${accountId}/whitespace`, { cache: "no-store" })
      .then(async (r) => {
        if (!r.ok) throw new Error(String(r.status));
        const j = (await r.json()) as Whitespace;
        if (typeof j?.catalog !== "number" || !Array.isArray(j.untried)) throw new Error("bad shape");
        if (live) setW(j);
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [accountId, attempt]);

  return (
    <section aria-label="Whitespace" className="rounded-xl border border-default bg-surface p-4">
      <h3 className="text-sm font-semibold text-primary">Whitespace</h3>
      {failed ? (
        <LoadFailedLine onRetry={() => { setFailed(false); setAttempt((n) => n + 1); }} className="mt-2 text-xs text-secondary">Couldn&apos;t read this account&apos;s product lines.</LoadFailedLine>
      ) : !w ? (
        <p className="mt-2 text-xs text-muted">Loading…</p>
      ) : w.catalog === 0 ? (
        <p className="mt-2 text-xs text-secondary">Set a product line on deals (open a deal, then Product line) to see what this account hasn&apos;t bought yet.</p>
      ) : (
        <div className="mt-2 space-y-2">
          {ROWS.filter((r) => w[r.key].length > 0).map((r) => (
            <div key={r.key}>
              <p className="text-[11px] font-semibold text-muted">{r.word}</p>
              <ul className="mt-0.5 flex flex-wrap gap-1">
                {w[r.key].map((p) => <li key={p} className={`rounded-full border px-2 py-0.5 text-[11px] ${r.tone}`}>{p}</li>)}
              </ul>
            </div>
          ))}
          {w.untried.length === 0 && <p className="text-xs text-secondary">Every product line has been offered to this account.</p>}
          {w.unlabelled > 0 && <p className="text-[11px] text-muted">{w.unlabelled} deal{w.unlabelled === 1 ? " has" : "s have"} no product line, so {w.unlabelled === 1 ? "it isn't" : "they aren't"} counted here.</p>}
        </div>
      )}
    </section>
  );
}
