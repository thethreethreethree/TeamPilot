"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Activity, ChevronDown, Loader2 } from "lucide-react";
import { useIsSalesCoachManager } from "@/lib/hooks/useCurrentUserRole";
import type { FeedItem } from "@/lib/coach/remote/activityFeed";
import LoadFailedLine from "@/components/ui/LoadFailedLine";

/**
 * Today → Activity (gap C-CI-88; Gong's team activity view): calls started, deals worked and Engage steps done, newest
 * first, over the last 7 days. A manager can switch to the whole team. Each line opens its call or its deal.
 */
const DEAL_WORD: Record<string, string> = { new: "New deal", won: "Won", lost: "Lost", stage: "Stage moved", amount: "Amount changed", close_slipped: "Close date pushed out", close_pulled_in: "Close date pulled in" };
const ENGAGE_WORD = { complete_step: "Flow step done", replied: "Customer replied", meeting_booked: "Meeting booked" } as const;
const when = (iso: string) => new Date(iso).toLocaleString(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" });

export function TeamActivity() {
  const isManager = useIsSalesCoachManager();
  const [scope, setScope] = useState<"mine" | "team">("mine");
  const [res, setRes] = useState<{ items: FeedItem[]; capped: boolean } | null>(null);
  const [failed, setFailed] = useState(false);
  // Try again runs the read again (2026-12-24 sweep: this line said only to refresh the page).
  const [attempt, setAttempt] = useState(0);
  const [names, setNames] = useState<Map<string, string>>(new Map());
  // Action Mode edits (2026-12-15): folded away by default; the feed is read the first time it is opened.
  const [opened, setOpened] = useState(false);

  useEffect(() => {
    if (!opened) return;
    let live = true;
    setRes(null);
    setFailed(false);
    fetch(`/api/coach/remote/activity?scope=${scope}&days=7`, { cache: "no-store" })
      .then(async (r) => {
        if (!r.ok) throw new Error(String(r.status));
        const j = (await r.json()) as { items: FeedItem[]; capped: boolean };
        if (live) setRes(j);
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [scope, opened, attempt]);
  useEffect(() => {
    if (!opened || scope !== "team") return;
    let live = true;
    fetch("/api/team", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { members?: Array<{ id: string; full_name: string | null }> } | null) => live && d && setNames(new Map((d.members ?? []).map((m) => [m.id, m.full_name ?? "Unnamed teammate"]))))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [scope, opened]);

  const who = (repId: string | null) => (scope === "team" && repId ? `${names.get(repId) ?? "A rep"} · ` : "");
  const line = (x: FeedItem) => {
    if (x.kind === "call")
      return (
        <Link href={`/dashboard/remote-sales/calls/${x.sessionId}`} className="text-primary hover:underline">
          {who(x.repId)}Call{x.label ? ` · ${x.label}` : ""}
          {x.inProgress ? <span className="ml-1 rounded bg-red-500/15 px-1 text-[10px] font-semibold text-red-700 dark:text-red-300">In progress</span> : null}
        </Link>
      );
    const label = x.kind === "deal" ? DEAL_WORD[x.change] ?? "Deal changed" : ENGAGE_WORD[x.action];
    return (
      <Link href={`/dashboard/remote-sales/pipeline?p=${x.prospectId}`} className="text-primary hover:underline">
        {who(x.repId)}
        {label} · {x.name ?? "Unnamed deal"}
      </Link>
    );
  };

  return (
    <details aria-label="Activity" className="group space-y-2 rounded-xl border border-default bg-surface p-3" onToggle={(e) => e.currentTarget.open && setOpened(true)}>
      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 [&::-webkit-details-marker]:hidden">
        <span className="flex items-center gap-1.5 text-xs font-semibold text-primary"><Activity className="h-3.5 w-3.5 text-brand" aria-hidden /> Activity, last 7 days</span>
        <ChevronDown className="h-4 w-4 text-muted transition-transform group-open:rotate-180" aria-hidden />
      </summary>
      <div className="mt-2 space-y-2">
      <div className="flex flex-wrap items-center justify-end gap-2">
        {isManager && (
          <div role="group" aria-label="Whose activity" className="inline-flex flex-wrap overflow-hidden rounded-lg border border-default">
            {(["mine", "team"] as const).map((s) => (
              <button key={s} type="button" aria-pressed={scope === s} onClick={() => setScope(s)} className={`px-2 py-0.5 text-[11px] ${scope === s ? "bg-brand/15 font-semibold text-primary" : "text-secondary hover:text-primary"}`}>
                {s === "mine" ? "Mine" : "Team"}
              </button>
            ))}
          </div>
        )}
      </div>
      {failed ? (
        <LoadFailedLine onRetry={() => setAttempt((n) => n + 1)} className="text-xs text-secondary">Couldn&apos;t load the activity.</LoadFailedLine>
      ) : !res ? (
        <p className="flex items-center gap-2 text-xs text-muted"><Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> Loading…</p>
      ) : res.items.length === 0 ? (
        <p className="text-xs text-secondary">No calls, deal changes or flow steps in the last 7 days.</p>
      ) : (
        <>
          <ol aria-label="Activity feed" className="max-h-80 space-y-1 overflow-y-auto text-xs">
            {res.items.map((x, i) => (
              <li key={i} className="flex gap-2">
                <span className="w-24 shrink-0 text-muted">{when(x.at)}</span>
                <span className="min-w-0 truncate">{line(x)}</span>
              </li>
            ))}
          </ol>
          {res.capped && <p className="text-[11px] text-muted">Showing the latest {res.items.length}.</p>}
        </>
      )}
      </div>
    </details>
  );
}
