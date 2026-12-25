"use client";

import { useEffect, useState } from "react";
import { perAccount, type TierRow } from "@/lib/coach/remote/revenue/activityByTier";
import LoadFailedLine from "@/components/ui/LoadFailedLine";

/**
 * Activity by account tier (Gong gap C-DASH-16): calls, emails or messages, and meetings in the last 90 days, by tier,
 * per account so tiers of different sizes compare fairly. Tiers are derived from deal value and the panel says so.
 * Collapsed by default under the accounts filters; hidden when nothing is on an account.
 */
const BARS: Array<{ key: "calls" | "emails" | "meetings"; label: string; tone: string }> = [
  { key: "calls", label: "Calls", tone: "bg-brand" },
  { key: "emails", label: "Emails or messages", tone: "bg-brand/60" },
  { key: "meetings", label: "Meetings", tone: "bg-brand/30" },
];

export function ActivityByTier({ scope }: { scope: "mine" | "team" }) {
  const [d, setD] = useState<{ days: number; tiers: TierRow[] } | null>(null);
  const [failed, setFailed] = useState(false);
  // Bumped by Try again: the read runs again.
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    setFailed(false);
    // The other scope's numbers go while this one loads (Accounts review 2026-12-21): Mine's tiers showed under Team.
    setD(null);
    fetch(`/api/coach/remote/accounts/activity-by-tier?scope=${scope}`, { cache: "no-store" })
      .then(async (r) => {
        if (!r.ok) throw new Error(String(r.status));
        const j = (await r.json()) as { days: number; tiers: TierRow[] };
        if (typeof j?.days !== "number" || !Array.isArray(j.tiers)) throw new Error("shape");
        if (live) setD(j);
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [scope, attempt]);
  if (failed) return <LoadFailedLine onRetry={() => { setFailed(false); setAttempt((n) => n + 1); }} className="text-[11px] text-muted">Couldn&apos;t read activity by account tier.</LoadFailedLine>;
  if (!d || d.tiers.every((t) => t.accounts === 0)) return null;
  const top = Math.max(1, ...d.tiers.flatMap((t) => BARS.map((b) => perAccount(t[b.key], t.accounts))));
  return (
    <details className="rounded-xl border border-default bg-surface p-3 text-xs">
      <summary className="cursor-pointer font-semibold text-primary">Activity by account tier — last {d.days} days</summary>
      <p className="mt-1 text-[11px] text-secondary">
        Tier 1 is the largest third of accounts by deal value (won plus open), Tier 3 the smallest; an account with no amount on its deals is Tier 3. Each bar is per account in the tier.
      </p>
      <div className="mt-2 space-y-2">
        {d.tiers.map((t) => (
          <div key={t.tier} data-tier={t.tier}>
            <p className="text-primary">
              Tier {t.tier} <span className="text-muted">· {t.accounts} account{t.accounts === 1 ? "" : "s"}{t.quiet ? `, ${t.quiet} with nothing logged` : ""}</span>
            </p>
            {t.accounts === 0 ? (
              <p className="text-[11px] text-muted">No accounts in this tier.</p>
            ) : (
              <ul className="mt-0.5 space-y-0.5">
                {BARS.map((b) => {
                  const per = perAccount(t[b.key], t.accounts);
                  return (
                    <li key={b.key} className="flex items-center gap-2" title={`${t[b.key]} in total across ${t.accounts} account${t.accounts === 1 ? "" : "s"}`}>
                      <span className="w-32 text-secondary">{b.label}</span>
                      <span className={`h-1.5 rounded-full ${b.tone}`} style={{ width: `${Math.max(per > 0 ? 3 : 0, Math.round((per / top) * 140))}px` }} aria-hidden />
                      <span className="tabular-nums text-secondary">{per} per account</span>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        ))}
      </div>
      <p className="mt-1 text-[11px] text-muted">Calls are ones you can open; emails, messages and meetings are those logged on the deals by your other tools.</p>
    </details>
  );
}
