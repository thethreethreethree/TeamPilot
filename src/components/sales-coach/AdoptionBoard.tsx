"use client";

import { Fragment, useEffect, useState } from "react";
import Link from "next/link";
import { Loader2 } from "lucide-react";
import { MIN_CLOSED_FOR_RATE } from "@/lib/coach/remote/adoption";
import { wholeDollars } from "@/lib/format/wholeDollars";
import LoadFailedLine from "@/components/ui/LoadFailedLine";

/**
 * Every tracked message on one board (2026-11-23; ledger F18.1): its share of calls since it started listening, its
 * goal, and whether it's on target. Selecting a message opens its Adoption view below.
 */
type Row = {
  id: string;
  name: string;
  calls: number;
  said: number;
  rate: number | null;
  goal: { direction: "at_least" | "at_most"; targetPct: number } | null;
  goalStatus: "met" | "not_met" | null;
  /** ?by=team (F18.4): this message's share of calls per team, same order as `teams`. */
  byTeam?: Array<{ teamId: string; calls: number; said: number; rate: number | null }>;
  /** ?basis=deals (RSS Phase 17b/17c; F18.2, F18.5): share of deals with a counted call where it was said; win rate said vs not. */
  byDeal?: { deals: number; said: number; rate: number | null; saidIn?: string[]; notIn?: string[]; outcomes: { saidClosed: number; saidWon: number; notClosed: number; notWon: number; saidWinRate: number | null; notWinRate: number | null } };
};
type Team = { id: string; name: string };
/** C-ENAB-32: a deal named on the By deal view (only deals the reader can see). */
type DealInfo = { name: string | null; amount: number | null; closeDate: string | null; stage: string | null; status: string };
const money = wholeDollars;
const pct = (r: number | null) => (r === null ? "—" : `${Math.round(r * 100)}%`);

export function AdoptionBoard({ onOpen, canManage = false }: { onOpen: (trackerId: string) => void; canManage?: boolean }) {
  const [days, setDays] = useState<30 | 90>(90);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [failed, setFailed] = useState(false);
  // Try again builds the board again (2026-12-24 sweep: it said only to refresh the page).
  const [attempt, setAttempt] = useState(0);
  // F18.4 (2026-11-26): managers can see each message by team — a manager and everyone below them.
  const [view, setView] = useState<"all" | "team" | "deals" | "rep">("all");
  const [teams, setTeams] = useState<Team[]>([]);
  const [dealInfo, setDealInfo] = useState<Record<string, DealInfo>>({});
  // C-ENAB-32: the message whose deals are open under its row on the By deal view.
  const [dealsOf, setDealsOf] = useState<string | null>(null);
  // Which view and period the rows were fetched for: a switch shows the spinner until its own rows arrive, never the
  // previous view's rows in the new view's table (review 2026-12-01).
  const [rowsFor, setRowsFor] = useState<string | null>(null);
  const want = `${view}|${days}`;

  useEffect(() => {
    let live = true;
    setRows(null);
    setFailed(false);
    fetch(`/api/coach/remote/trackers/adoption-board?days=${days}${view === "team" ? "&by=team" : view === "rep" ? "&by=rep" : view === "deals" ? "&basis=deals" : ""}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((j: { rows: Row[]; teams?: Team[]; deals?: Record<string, DealInfo> }) => {
        if (!live) return;
        setRows(j.rows);
        setTeams(j.teams ?? []);
        setDealInfo(j.deals ?? {});
        setRowsFor(`${view}|${days}`);
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [days, view, attempt]);

  if (rows && rows.length === 0) return null;
  return (
    <section aria-label="Message adoption" className="mb-4 rounded-xl border border-default bg-surface p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-primary">How often each message is said</h3>
        <div className="flex items-center gap-2">
        <div role="group" aria-label="View" className="inline-flex flex-wrap overflow-hidden rounded-lg border border-default text-xs">
          {/* By deal (Phase 17b) is open to everyone — it counts only the calls and deals the reader can see. */}
          {((canManage ? ["all", "deals", "team", "rep"] : ["all", "deals"]) as Array<"all" | "deals" | "team" | "rep">).map((v) => (
            <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)} className={`px-2 py-0.5 ${view === v ? "bg-brand/15 font-semibold text-primary" : "text-secondary"}`}>
              {v === "all" ? "By call" : v === "deals" ? "By deal" : v === "team" ? "By team" : "By rep"}
            </button>
          ))}
        </div>
        <div role="group" aria-label="Period" className="inline-flex flex-wrap overflow-hidden rounded-lg border border-default text-xs">
          {([30, 90] as const).map((d) => (
            <button key={d} type="button" aria-pressed={days === d} onClick={() => setDays(d)} className={`px-2 py-0.5 ${days === d ? "bg-brand/15 font-semibold text-primary" : "text-secondary"}`}>
              {d} days
            </button>
          ))}
        </div>
        </div>
      </div>
      {failed ? (
        <LoadFailedLine onRetry={() => setAttempt((n) => n + 1)} className="mt-2 text-xs text-muted">Couldn&apos;t build the board.</LoadFailedLine>
      ) : !rows || rowsFor !== want ? (
        <p className="mt-2 flex items-center gap-1.5 text-xs text-muted"><Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> Counting…</p>
      ) : view === "deals" ? (
        <div className="mt-2 overflow-x-auto" aria-label="Adoption by deal">
          <table className="w-full min-w-[34rem] text-left text-xs">
            <thead className="text-[10px] uppercase tracking-wide text-muted">
              <tr>
                <th className="py-1 pr-2 font-medium">Message</th>
                <th className="py-1 pr-2 text-right font-medium">Share of deals</th>
                <th className="py-1 pr-2 text-right font-medium">Deals</th>
                <th className="py-1 pr-2 text-right font-medium" title="Closed deals where it was said on at least one call">Won when said</th>
                <th className="py-1 text-right font-medium" title="Closed deals where it was never said">Won when not said</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const d = r.byDeal;
                const o = d?.outcomes;
                const won = (rate: number | null, w: number, c: number) => (
                  <>
                    <span className={rate === null ? "text-muted" : "text-primary"}>{rate === null ? "—" : `${Math.round(rate * 100)}%`}</span>
                    <span className="ml-1 text-[10px] text-muted">{w} of {c}</span>
                  </>
                );
                const open = dealsOf === r.id;
                return (
                  <Fragment key={r.id}>
                  <tr className="border-t border-default">
                    <td className="py-1.5 pr-2">
                      <button type="button" onClick={() => onOpen(r.id)} className="text-left font-medium text-primary hover:underline">{r.name}</button>
                    </td>
                    <td className="py-1.5 pr-2 text-right tabular-nums text-primary">{pct(d?.rate ?? null)}</td>
                    <td className="py-1.5 pr-2 text-right tabular-nums text-secondary">
                      {d && d.deals > 0 && d.saidIn ? (
                        <button type="button" aria-expanded={open} onClick={() => setDealsOf(open ? null : r.id)} className="tabular-nums underline-offset-2 hover:underline" title="Show which deals">
                          {d.said} of {d.deals}
                        </button>
                      ) : d ? `${d.said} of ${d.deals}` : "—"}
                    </td>
                    <td className="py-1.5 pr-2 text-right tabular-nums">{o ? won(o.saidWinRate, o.saidWon, o.saidClosed) : "—"}</td>
                    <td className="py-1.5 text-right tabular-nums">{o ? won(o.notWinRate, o.notWon, o.notClosed) : "—"}</td>
                  </tr>
                  {open && d?.saidIn && (
                    <tr>
                      <td colSpan={5} className="pb-2">
                        <DealList title="Said on" ids={d.saidIn} info={dealInfo} />
                        <DealList title="Never said on" ids={d.notIn ?? []} info={dealInfo} />
                      </td>
                    </tr>
                  )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
          <p className="mt-1 text-[10px] text-muted">
            A deal counts once, as said if any of its calls said it. Win rates use closed deals and show once each side has at least {MIN_CLOSED_FOR_RATE}; they show what happened alongside the message, not that saying it won the deal.
          </p>
        </div>
      ) : view === "team" || view === "rep" ? (
        teams.length === 0 ? (
          <p className="mt-2 text-xs text-muted">{view === "rep" ? "No calls in this period yet." : "No teams yet — teams appear once people have a manager set on the Team page."}</p>
        ) : (
          <div className="mt-2 overflow-x-auto" aria-label={view === "rep" ? "Adoption by rep" : "Adoption by team"}>
            <table className="w-full text-left text-xs">
              <thead className="text-[10px] uppercase tracking-wide text-muted">
                <tr>
                  <th className="py-1 pr-2 font-medium">Message</th>
                  {teams.map((t) => (
                    <th key={t.id} className="py-1 pr-2 text-right font-medium">{t.name}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} className="border-t border-default">
                    <td className="py-1.5 pr-2">
                      <button type="button" onClick={() => onOpen(r.id)} className="text-left font-medium text-primary hover:underline">
                        {r.name}
                      </button>
                    </td>
                    {teams.map((t) => {
                      const c = r.byTeam?.find((x) => x.teamId === t.id);
                      return (
                        <td key={t.id} className="py-1.5 pr-2 text-right tabular-nums">
                          <span className="text-primary">{pct(c?.rate ?? null)}</span>
                          <span className="ml-1 text-[10px] text-muted">{c ? `${c.said}/${c.calls}` : ""}</span>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="mt-1 text-[10px] text-muted">
              {view === "rep"
                ? "Each person's share of their own calls where the message was said, with said/calls — read beside how many calls they had."
                : "A team is a manager and everyone below them, so a larger team includes the teams under it."}
            </p>
          </div>
        )
      ) : (
        <div className="mt-2 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="text-[10px] uppercase tracking-wide text-muted">
              <tr>
                <th className="py-1 pr-2 font-medium">Message</th>
                <th className="py-1 pr-2 text-right font-medium">Share of calls</th>
                <th className="py-1 pr-2 text-right font-medium">Calls</th>
                <th className="py-1 pr-2 font-medium">Goal</th>
                <th className="py-1 font-medium">Status</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-t border-default">
                  <td className="py-1.5 pr-2">
                    <button type="button" onClick={() => onOpen(r.id)} className="text-left font-medium text-primary hover:underline">
                      {r.name}
                    </button>
                  </td>
                  <td className="py-1.5 pr-2 text-right tabular-nums text-primary">{pct(r.rate)}</td>
                  <td className="py-1.5 pr-2 text-right tabular-nums text-secondary">{r.said} of {r.calls}</td>
                  <td className="py-1.5 pr-2 text-secondary">{r.goal ? `${r.goal.direction === "at_least" ? "≥" : "≤"} ${r.goal.targetPct}%` : "—"}</td>
                  <td className={`py-1.5 ${r.goalStatus === "met" ? "text-emerald-700 dark:text-emerald-300" : r.goalStatus === "not_met" ? "text-amber-700 dark:text-amber-300" : "text-muted"}`}>
                    {r.goalStatus === "met" ? "On target" : r.goalStatus === "not_met" ? "Not there yet" : r.goal ? "No calls yet" : "No goal"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-1 text-[10px] text-muted">Each message counts calls since it started listening, on each call&apos;s current transcript.</p>
        </div>
      )}
    </section>
  );
}

/**
 * C-ENAB-32 (Gong initiative board "deals where it was mentioned"): the deals on one side — said on at least one counted
 * call, or never — with amount, close date, stage and status, the larger first. Each links to its deal.
 */
function DealList({ title, ids, info }: { title: string; ids: string[]; info: Record<string, DealInfo> }) {
  const list = ids.map((id) => ({ id, d: info[id] })).filter((x): x is { id: string; d: DealInfo } => !!x.d).sort((a, b) => (b.d.amount ?? -1) - (a.d.amount ?? -1));
  return (
    <div className="mt-1">
      <p className="text-[10px] font-semibold uppercase tracking-wide text-muted">{title} ({list.length})</p>
      {list.length === 0 ? (
        <p className="text-[11px] text-muted">None.</p>
      ) : (
        <ul className="space-y-0.5">
          {list.map(({ id, d }) => (
            <li key={id} className="text-[11px] text-secondary">
              <Link href={`/dashboard/remote-sales/pipeline?p=${id}`} className="text-brand hover:underline">{d.name ?? "Unnamed deal"}</Link>
              <span className="tabular-nums text-primary"> {d.amount === null ? "no amount" : money(d.amount)}</span>
              <span className="text-muted">
                {" "}· {d.status === "won" ? "Won" : d.status === "lost" ? "Lost" : d.stage ?? "Open"}
                {d.status === "open" && d.closeDate ? ` · closes ${d.closeDate.slice(0, 10)}` : ""}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
