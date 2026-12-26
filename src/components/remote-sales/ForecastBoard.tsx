"use client";

import { SuggestedForecast } from "./SuggestedForecast";
import { ForecastScenarios } from "./ForecastScenarios";
import { PathToTarget } from "./PathToTarget";
import { KeyDeals } from "./KeyDeals";
import { forecastAlerts, type ForecastAlert } from "@/lib/coach/remote/revenue/forecastAlerts";
import { RenewalForecastPanel } from "./RenewalForecastPanel";
import { QuarterReview } from "./QuarterReview";
import { commitPattern, patternWords, quarterCalls } from "@/lib/coach/remote/revenue/commitPattern";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import LoadFailedLine from "@/components/ui/LoadFailedLine";
import type { CategoryDef } from "@/lib/coach/remote/revenue/dealCategory";
import { accuracyBand, accuracyOverQuarter, attainment, heatBand, HEAT_BANDS, categoryTotal, coverage, latest, warnedDeals, metrics, monthsOf, movement, pace, periodOf, pipelineCreated, rollUp, scopeTarget, shiftPeriod, splitFromDeals, standingAtEnd, dealCategories, splitMatches, type FDeal, type Submission, WEEKDAYS } from "@/lib/coach/remote/revenue/forecast";
import { toCsv } from "@/lib/export/toCsv";
import { GROUP_WORD, NOT_SET, groupRollUp, type GroupKind } from "@/lib/coach/remote/revenue/dealGroups";
import { dealRisk, viewerTimeZone } from "@/lib/coach/remote/dealRisk";
import { useRiskLimits } from "@/lib/hooks/useRiskLimits";
import { errorText } from "@/lib/http/errorText";
import { sendJson } from "@/lib/http/fetchJson";
import { useLatestOnly } from "@/lib/hooks/useLatestOnly";
import { typedAmount, NOT_AN_AMOUNT } from "@/lib/format/typedAmount";
import { wholeDollars } from "@/lib/format/wholeDollars";

/**
 * Pipeline → Forecast → the board (revenue Phase 6, 0376; Gong M22). One row per person in view — you, or your team —
 * for a quarter: Closed won and Open closing (computed from the pipeline in view), Commit and Best case (submitted),
 * and Target. You submit your own numbers (no note: free text could quote a customer, 0381); a manager sets targets for the reps under them. The team row
 * adds everyone's latest numbers and says how many have submitted. Last quarter's accuracy (Commit ÷ closed won) shows
 * in Gong's colours.
 * Revenue Phase 13a (Gong F22.9, F23.7): each person's pace against a straight line to their target, the board as CSV,
 * and attainment (closed won ÷ target) over the last four quarters.
 */
const money = wholeDollars;
// Gong's green / pink / red, in the brand's warm palette (docs/BRAND.md: no red or green), each with a word so the
// colour is never the only signal.
const BAND = { green: "bg-brand/20 text-primary", pink: "bg-amber-500/15 text-amber-700 dark:text-amber-300", red: "border border-amber-500/40 text-amber-700 dark:text-amber-300" } as const;
const BAND_WORD = { green: "on target", pink: "close", red: "off" } as const;

type Data = { period: string; viewerId: string; submissions: Submission[]; targets: Array<{ userId: string; period: string; amount: number; team?: boolean }>; dueWeekday?: number | null; canSetDue?: boolean };

export function ForecastBoard({ deals, people, isManager, nameOf, today, timeZone, teamView = true, categoryList }: { deals: FDeal[]; people: string[]; isManager: boolean; nameOf: (id: string) => string | null; today: string; /** The zone `today` is in (review 2026-12-20). */ timeZone?: string; teamView?: boolean; /** The company's own category names (0462). */ categoryList?: CategoryDef[] }) {
  // C-FCST-19: the same warning verdict as the deal board (dealRisk at the company's limits), consumed here (§2.2).
  const risk0 = useRiskLimits();
  const [period, setPeriod] = useState(periodOf(today));
  // C-FCST-05 (Gong F22 "roll up by team, region, product line"): the board by person (the default), or by the deals'
  // region or product line.
  const [by, setBy] = useState<"person" | GroupKind>("person");
  const [data, setData] = useState<Data | null>(null);
  const [failed, setFailed] = useState(false);
  // "team_target" (0386, revenue phase 7): the viewer's own team's quarterly revenue target.
  const [editing, setEditing] = useState<{ userId: string; col: "commit" | "best_case" | "target" | "team_target" } | null>(null);
  const [amount, setAmount] = useState("");
  const amountRef = useRef("");
  useEffect(() => { amountRef.current = amount; }, [amount]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  // 0434 (F22.3): an optional split of a Commit / Best case across the quarter's three months; null = not split.
  const [split, setSplit] = useState<string[] | null>(null);
  useEffect(() => setSplit(null), [editing]);
  const splitRef = useRef<string[] | null>(null);
  useEffect(() => { splitRef.current = split; }, [split]);

  const beginLoad = useLatestOnly();
  // `quiet`: a read after a save keeps the board (and the editor) on screen when it fails, and says whether it worked
  // (supervisor round 32: a failed re-read replaced the whole board, and the line said it had been read).
  // Returns the forecast it read, or null when the read failed or a newer one replaced it.
  const load = useCallback(async (quiet = false): Promise<Data | null> => {
    const isLatest = beginLoad();
    if (!quiet) setFailed(false);
    try {
      const r = await fetch(`/api/coach/remote/forecast?period=${period}`, { cache: "no-store" });
      if (!isLatest()) return null;
      if (!r.ok) throw new Error(String(r.status));
      const j = (await r.json()) as Partial<Data>;
      if (!isLatest()) return null;
      // A reply in any other shape is a failed read, said as one — never a board built on nothing.
      if (!Array.isArray(j.submissions) || !Array.isArray(j.targets) || typeof j.viewerId !== "string") throw new Error("shape");
      setData(j as Data);
      return j as Data;
    } catch {
      if (isLatest() && !quiet) setFailed(true);
      return null;
    }
  }, [period, beginLoad]);
  useEffect(() => {
    setData(null);
    void load();
  }, [load]);

  // Each deal's category is the one the pipeline loaded with it (review 2026-12-20): one source for every column below.
  const categories = useMemo(() => dealCategories(deals), [deals]);
  const rows = useMemo(() => {
    const ids = new Set(people);
    // Your own row belongs on your board and on the whole team's, never on one picked rep's (review 2026-12-15): it
    // added your commit and target to theirs and judged your row against their deals.
    const oneRep = !teamView && people.length > 0 && !(data && people.includes(data.viewerId));
    if (data && !oneRep) ids.add(data.viewerId);
    return [...ids];
  }, [people, data, teamView]);

  const savingRef = useRef(false);
  // A save with no answer may have appended the submission: Save waits until the amount or a month is changed, so
  // the same forecast is never one stray press from being sent twice (round 31).
  // The values that were sent, not a flag reset by an effect: a flag set after the re-read landed on an amount typed
  // while it saved, and held a correction that was never sent (supervisor round 33).
  // Its reason is its own line under Save, and Save turns into a deliberate "Save again anyway" (cross-exam round 37,
  // BROKEN 1 and 2). A submission is a new row, so a re-read with one more row of this amount means it was saved.
  const formKey = JSON.stringify([editing, amount.trim(), split]);
  type Sent = { key: string; sentAmount: string; sentSplit: string; v: number; col: string; isTarget: boolean; before: number; period: string };
  const [held, setHeld] = useState<{ key: string; read: "absent" | "failed" | "target"; sent: Sent } | null>(null);
  const saveHeld = held !== null && held.key === formKey;
  // A submission whose re-read failed keeps Save off, with Try again that reads in place; a target sets the same value
  // again, so it never waits (cross-exam round 39, D6).
  const saveShut = saveHeld && held?.read === "failed" && !held.sent.isTarget;
  // Reads the forecast after a save with no answer, and says what it shows. Try again on a failed read runs it again.
  const judgeUnknown = async (p: Sent) => {
    const read = await load(true);
    const rowsOf = (d: Data) => d.submissions.filter((x) => x.userId === d.viewerId && x.period === p.period && x.category === p.col && x.amount === p.v).length;
    if (read && !p.isTarget && rowsOf(read) > p.before) {
      setHeld(null);
      if (amountRef.current === p.sentAmount && JSON.stringify(splitRef.current) === p.sentSplit) {
        setEditing(null);
        setAmount("");
      }
      setMsg(`Saved ${money(p.v)}. The answer was lost on the way back, but it is in the forecast.`);
      return;
    }
    setHeld({ key: p.key, read: !read ? "failed" : p.isTarget ? "target" : "absent", sent: p });
  };
  const save = async () => {
    if (!editing || !data || saveShut) return;
    const sentKey = formKey;
    const sentAmount = amount;
    const sentSplit = JSON.stringify(split);
    // "abc" read as 0 and submitted a forecast of $0 (2026-12-15): text that is no amount is said, nothing sent.
    const v = typedAmount(amount);
    if (v === "empty") return setMsg("Enter an amount.");
    if (v === null) return setMsg(NOT_AN_AMOUNT);
    const typedMonths = split ? split.map(typedAmount) : null;
    if (typedMonths?.some((m) => m === null)) return setMsg("One of the months isn't a number — type it like 12500, or leave it empty for 0.");
    // A ref, not only `busy` (review 2026-12-15): each save appends a submission or a target, and a double click
    // would add two, which also shows as a movement in the forecast history.
    if (savingRef.current) return;
    savingRef.current = true;
    setBusy(true);
    setMsg(null);
    try {
      const months = typedMonths ? typedMonths.map((m) => (typeof m === "number" ? m : 0)) : null;
      if (months && !splitMatches(months, v)) {
        setBusy(false);
        return setMsg(`The three months add up to ${money(months.reduce((a, b) => a + b, 0))}, not ${money(v)}.`);
      }
      const body = editing.col === "target" || editing.col === "team_target"
        ? { kind: "target", period, userId: editing.userId, amount: v, ...(editing.col === "team_target" ? { team: true } : {}) }
        : { kind: "submit", period, category: editing.col, amount: v, ...(months ? { months } : {}) };
      const isTarget = editing.col === "target" || editing.col === "team_target";
      const sentCol = editing.col;
      const rowsOf = (d: Data) => d.submissions.filter((x) => x.userId === d.viewerId && x.period === period && x.category === sentCol && x.amount === v).length;
      const before = rowsOf(data);
      const res = await sendJson("/api/coach/remote/forecast", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      if (res.unknown) {
        await judgeUnknown({ key: sentKey, sentAmount, sentSplit, v, col: sentCol, isTarget, before, period });
        return;
      }
      setHeld(null);
      if (!res.ok) throw new Error((res.j as { error?: string }).error ?? "Couldn't save that.");
      // The editor closes only while it still holds what was sent: an amount changed during the save stays, with a line
      // saying the first one was saved (supervisor round 33: the correction was wiped and the typo kept).
      // A month of the split counts too: closing the editor reset a split edited while it saved (cross-exam round 35, D7).
      const changed = amountRef.current !== sentAmount || JSON.stringify(splitRef.current) !== sentSplit;
      if (!changed) {
        setEditing(null);
        setAmount("");
      }
      const read = await load(true);
      if (changed) setMsg(`Saved ${money(v)}. You changed it while it saved: press Save to send the new one.`);
      else if (!read) setMsg("Saved. The forecast could not be read again, so the board does not show the change yet.");
    } catch (e) {
      setMsg(errorText(e, "Couldn't save that."));
    } finally {
      savingRef.current = false;
      setBusy(false);
    }
  };

  const setDueDay = async (weekday: number) => {
    setBusy(true);
    setMsg(null);
    try {
      const r = await fetch("/api/coach/remote/forecast", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind: "due_day", weekday }) });
      const j = (await r.json().catch(() => ({}))) as { error?: string };
      if (!r.ok) throw new Error(j.error ?? "Couldn't save the due day.");
      await load();
    } catch (e) {
      setMsg(errorText(e, "Couldn't save the due day."));
    } finally {
      setBusy(false);
    }
  };

  if (failed) {
    return (
      <p role="alert" className="text-xs text-secondary">
        Couldn&apos;t load the forecast.{" "}
        <button type="button" className="underline" onClick={() => void load()}>
          Try again
        </button>
      </p>
    );
  }
  if (!data) return <p className="flex items-center gap-2 text-xs text-muted"><Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> Loading the forecast…</p>;

  const prev = shiftPeriod(period, -1);
  const target = (u: string) => data.targets.find((t) => t.userId === u && t.period === period && !t.team)?.amount ?? null;
  // The team's own target (set by its manager), else the sum of its people's targets, said as a sum.
  const teamTarget = data.targets.find((t) => t.team && t.userId === data.viewerId && t.period === period)?.amount ?? null;
  const cell = (u: string, col: "commit" | "best_case" | "target") => {
    const own = u === data.viewerId;
    const canEdit = col === "target" ? isManager : own;
    const sub = col === "target" ? null : latest(data.submissions, u, period, col);
    const value = col === "target" ? target(u) : sub?.amount ?? null;
    const label = value === null ? (canEdit ? (col === "target" ? "Set" : "Submit") : "—") : money(value);
    // A submitted number anyone may open (the deals behind it, how it moved); only its owner (or, for a target, a
    // manager) can change it.
    return canEdit || sub ? (
      <button type="button" onClick={() => { setEditing({ userId: u, col }); setAmount(value === null ? "" : String(value)); setMsg(null); }} title={sub ? `Submitted ${new Date(sub.createdAt).toLocaleString()}` : undefined} className={`rounded px-1.5 py-0.5 tabular-nums underline-offset-2 hover:underline ${value === null ? "text-secondary" : "font-semibold text-primary"}`}>
        {label}
      </button>
    ) : (
      <span className={`tabular-nums ${value === null ? "text-muted" : "text-primary"}`}>{label}</span>
    );
  };
  const team = rows.length > 1;
  const commitTeam = rollUp(data.submissions, rows, period, "commit");
  const bestTeam = rollUp(data.submissions, rows, period, "best_case");
  const mAll = metrics(deals, period);
  const targetTeam = rows.reduce((s, u) => s + (target(u) ?? 0), 0);
  // 0394/0395: a split can credit part of a deal to someone not shown here; said, so the rows never seem to miss money.
  const shownWon = rows.reduce((s, u) => s + metrics(deals, period, u).closedWon, 0);
  const outsideWon = Math.max(0, Math.round(mAll.closedWon - shownWon));
  // Pipeline coverage (gap C-FCST-16): open pipeline closing this quarter ÷ what is left to the target. Said as a ratio,
  // never coloured against a benchmark; Omitted deals are left out and said.
  // C-DASH-05: pipeline created this quarter — deals opened in it, whatever became of them.
  const createdLine = (c: ReturnType<typeof pipelineCreated>, extra = "") =>
    c.count ? (
      <span className={`block text-[10px] text-muted${extra}`} title="Deals opened this quarter, whether still open, won or lost">
        {money(c.amount)} created ({c.count} deal{c.count === 1 ? "" : "s"}{c.unpriced ? `, ${c.unpriced} unpriced` : ""})
      </span>
    ) : null;
  const coverWords = (c: ReturnType<typeof coverage>) =>
    !c ? null : c.reached ? "Target reached" : `${(Math.floor(c.ratio! * 10) / 10).toFixed(1)}× coverage`;
  const coverTitle = (c: NonNullable<ReturnType<typeof coverage>>) =>
    c.reached
      ? "Closed won already meets the target"
      : `${money(c.open)} open closing this quarter ÷ ${money(c.remaining)} still needed to reach the target${c.omitted ? ` · ${c.omitted} deal${c.omitted === 1 ? "" : "s"} marked Omitted left out` : ""}${c.unpriced ? ` · ${c.unpriced} with no amount not counted` : ""}`;
  // A deal row without the facts dealRisk needs (createdAt) can't be judged: it is shown as no warning, never guessed.
  const judge = (d: FDeal) => ("createdAt" in d && typeof (d as { createdAt?: unknown }).createdAt === "string" ? dealRisk(d as unknown as Parameters<typeof dealRisk>[0], today, risk0.limits, timeZone ?? viewerTimeZone()).level : "ok");
  const warnLine = (w: { atRisk: FDeal[]; watch: FDeal[] }, extra = "") =>
    w.atRisk.length + w.watch.length === 0 ? null : (
      <span className={`block text-[10px] ${w.atRisk.length ? "text-amber-700 dark:text-amber-300" : "text-muted"}${extra}`} title={[...w.atRisk.map((d) => `At risk: ${d.name ?? "Unnamed deal"}`), ...w.watch.map((d) => `Watch: ${d.name ?? "Unnamed deal"}`)].join("\n")}>
        {[w.atRisk.length ? `${w.atRisk.length} at risk` : "", w.watch.length ? `${w.watch.length} watch` : ""].filter(Boolean).join(" · ")}
      </span>
    );
  // The one rule shared with the deal board's quarter line (C-DEAL-75): team target in the team view, else the sum.
  const teamCoverTarget = scopeTarget(data.targets, data.viewerId, period, rows, teamView);

  return (
    <section aria-label="Forecast board" className="space-y-2 rounded-xl border border-default bg-surface p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-xs font-semibold text-primary">Forecast board</p>
          {/* 0391 (F22.4): when forecasts are due; anyone who forecasts and hasn't submitted that week gets a bell reminder from the night run before it. */}
          {data.dueWeekday === null ? (
            <span role="alert" className="text-[11px] text-muted">Couldn&apos;t read the due day</span>
          ) : data.canSetDue ? (
            <label className="flex items-center gap-1 text-[11px] text-secondary">
              Due every
              <select value={data.dueWeekday ?? 1} disabled={busy} aria-label="Forecast due day" onChange={(e) => void setDueDay(Number(e.currentTarget.value))} className="rounded border border-default bg-base px-1 py-0.5 text-[11px] text-primary">
                {WEEKDAYS.map((w, i) => <option key={w} value={i}>{w}</option>)}
              </select>
            </label>
          ) : (
            <span className="text-[11px] text-secondary">Due every {WEEKDAYS[data.dueWeekday ?? 1]}</span>
          )}
        </div>
        <div role="group" aria-label="Quarter" className="inline-flex flex-wrap overflow-hidden rounded-lg border border-default text-[11px]">
          {[-1, 0, 1].map((k) => {
            const p = shiftPeriod(periodOf(today), k);
            return (
              <button key={p} type="button" aria-pressed={period === p} onClick={() => setPeriod(p)} className={`px-2 py-1 ${period === p ? "bg-brand/15 font-semibold text-primary" : "text-secondary hover:text-primary"}`}>
                {p.replace("-", " ")}
              </button>
            );
          })}
        </div>
      </div>
      <div role="group" aria-label="Roll up by" className="flex flex-wrap items-center gap-1 text-[11px] text-secondary">
        Roll up by
        {(["person", "region", "product_line", "deal_type"] as const).map((k) => (
          <button key={k} type="button" aria-pressed={by === k} onClick={() => setBy(k)} className={`rounded-md border border-default px-2 py-0.5 ${by === k ? "bg-brand/15 font-semibold text-primary" : "hover:text-primary"}`}>
            {k === "person" ? "Person" : GROUP_WORD[k]}
          </button>
        ))}
      </div>
      {by !== "person" ? (
        <GroupTable kind={by} rows={groupRollUp(deals, categories, period, by, rows.length === 1 ? rows[0] : undefined)} share={rows.length === 1} />
      ) : (<>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[40rem] text-left text-xs">
          <thead className="text-[10px] uppercase tracking-wide text-muted">
            <tr>
              <th className="px-2 py-1.5 font-medium">Person</th>
              <th className="px-2 py-1.5 text-right font-medium" title="Won deals that closed in this quarter">Closed won</th>
              <th className="px-2 py-1.5 text-right font-medium" title="Open deals expected to close in this quarter">Open closing</th>
              <th className="px-2 py-1.5 text-right font-medium">Commit</th>
              <th className="px-2 py-1.5 text-right font-medium">Best case</th>
              <th className="px-2 py-1.5 text-right font-medium">Target</th>
              <th className="px-2 py-1.5 text-right font-medium" title={`${prev}: the Commit standing at its end ÷ closed won`}>Last quarter</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((u) => {
              const m = metrics(deals, period, u);
              const t = target(u);
              const lastCommit = standingAtEnd(data.submissions, u, prev, "commit");
              const prevWon = metrics(deals, prev, u).closedWon;
              const acc = lastCommit ? accuracyBand(lastCommit.amount, prevWon) : null;
              // Week by week (each submission is a snapshot): how the Commit standing compared with what closed.
              const weekly = accuracyOverQuarter(data.submissions, u, prev, prevWon, timeZone ?? null)
                .map((w) => `${w.asOf}: ${money(w.forecast)}${w.accuracy ? ` (${Math.round(w.accuracy.ratio * 100)}%)` : ""}`)
                .join("\n");
              return (
                <tr key={u} className="border-t border-default">
                  <td className="px-2 py-1.5 text-primary">{u === data.viewerId ? "You" : nameOf(u) ?? "A rep"}</td>
                  <td className="px-2 py-1.5 text-right tabular-nums text-primary">
                    {money(m.closedWon)}
                    {t ? <span className="block text-[10px] text-muted">{Math.round((m.closedWon / t) * 100)}% of target</span> : null}
                    {(() => {
                      const pc = pace(m.closedWon, t, period, today);
                      return pc && pc.dayOf < pc.days ? (
                        <span className="block text-[10px] text-muted" title={`Day ${pc.dayOf} of ${pc.days}: a straight line to the target would be at ${money(pc.expected)} today`}>
                          {Math.abs(pc.gap) < 0.5 ? "on pace" : pc.ahead ? `${money(pc.gap)} ahead of pace` : `${money(-pc.gap)} behind pace`}
                        </span>
                      ) : null;
                    })()}
                  </td>
                  <td className="px-2 py-1.5 text-right tabular-nums text-secondary">
                    {money(m.openClosing)}
                    {m.openUnpriced ? <span className="block text-[10px] text-muted">{m.openUnpriced} unpriced</span> : null}
                    {(() => {
                      const c = coverage(deals, categories, period, t, today, u);
                      return c ? <span className="block text-[10px] text-muted" title={coverTitle(c)}>{coverWords(c)}</span> : null;
                    })()}
                    {warnLine(warnedDeals(deals, period, judge, u))}
                    {createdLine(pipelineCreated(deals, period, u))}
                  </td>
                  <td className="px-2 py-1.5 text-right">
                    {cell(u, "commit")}
                    {(() => {
                      // 0412 (F22.6): what the deals marked Commit add up to, beside the number submitted.
                      const ct = categoryTotal(deals, categories, period, u, "commit");
                      return ct.count ? <span className="block text-[10px] text-muted" title="Open deals closing this quarter marked Commit">{ct.count} marked: {money(ct.amount)}</span> : null;
                    })()}
                  </td>
                  <td className="px-2 py-1.5 text-right">{cell(u, "best_case")}</td>
                  <td className="px-2 py-1.5 text-right">{cell(u, "target")}</td>
                  <td className="px-2 py-1.5 text-right">
                    {acc ? <span title={weekly || undefined} className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${BAND[acc.band]}`}>{Math.round(acc.ratio * 100)}% · {BAND_WORD[acc.band]}</span> : <span className="text-muted">—</span>}
                    {/* C-FCST-28: the same side quarter after quarter (sandbagging / hero commits), from their own record. */}
                    {(() => {
                      const calls = quarterCalls(data.submissions, deals, u, period);
                      const pat = commitPattern(calls);
                      if (!pat) return null;
                      const w = patternWords(pat, calls.length);
                      return <span title={w.detail} className="mt-0.5 block text-[10px] font-semibold text-amber-700 dark:text-amber-300">{w.label}</span>;
                    })()}
                  </td>
                </tr>
              );
            })}
            {team && (
              <tr className="border-t-2 border-default font-semibold">
                <td className="px-2 py-1.5 text-primary">Team</td>
                <td className="px-2 py-1.5 text-right tabular-nums text-primary">{money(mAll.closedWon)}</td>
                <td className="px-2 py-1.5 text-right tabular-nums text-secondary">
                  {money(mAll.openClosing)}
                  {(() => {
                    const c = coverage(deals, categories, period, teamCoverTarget, today);
                    return c ? <span className="block text-[10px] font-normal text-muted" title={coverTitle(c)}>{coverWords(c)}</span> : null;
                  })()}
                  {warnLine(warnedDeals(deals, period, judge), " font-normal")}
                  {createdLine(pipelineCreated(deals, period), " font-normal")}
                </td>
                <td className="px-2 py-1.5 text-right tabular-nums text-primary">{money(commitTeam.amount)}<span className="block text-[10px] font-normal text-muted">{commitTeam.submitted} of {commitTeam.of} submitted</span></td>
                <td className="px-2 py-1.5 text-right tabular-nums text-primary">{money(bestTeam.amount)}<span className="block text-[10px] font-normal text-muted">{bestTeam.submitted} of {bestTeam.of} submitted</span></td>
                <td className="px-2 py-1.5 text-right tabular-nums text-primary">
                  {/* The team's own target belongs to the whole-team view only (review 2026-11-27): with one rep picked, this
                      row is that rep's deals, so it shows the sum of targets in view, not the team's. */}
                  {isManager && teamView ? (
                    <button type="button" onClick={() => { setEditing({ userId: data.viewerId, col: "team_target" }); setAmount(teamTarget === null ? "" : String(teamTarget)); setMsg(null); }} className="rounded px-1.5 py-0.5 tabular-nums underline-offset-2 hover:underline">
                      {teamTarget !== null ? money(teamTarget) : targetTeam ? money(targetTeam) : "Set team target"}
                    </button>
                  ) : (
                    <span>{teamView && teamTarget !== null ? money(teamTarget) : targetTeam ? money(targetTeam) : "—"}</span>
                  )}
                  {teamView && teamTarget !== null ? (
                    teamTarget > 0 ? <span className="block text-[10px] font-normal text-muted">{Math.round((mAll.closedWon / teamTarget) * 100)}% of team target</span> : null
                  ) : targetTeam ? (
                    <span className="block text-[10px] font-normal text-muted">sum of people&apos;s targets</span>
                  ) : null}
                </td>
                <td />
              </tr>
            )}
          </tbody>
        </table>
        {outsideWon > 0 && <p className="mt-1 text-[10px] text-muted">{money(outsideWon)} of Closed won here is credited by deal splits to people not on this board.</p>}
      </div>
      {/* C-FCST-23: the board's own numbers, raised as alerts when they cross a plain line. */}
      <ForecastAlerts alerts={forecastAlerts({ deals, categories: categories, period, today, people: rows, targetOf: target })} who={(u) => (u === data.viewerId ? "You" : nameOf(u) ?? "A rep")} />
      {/* C-FCST-18: which deals closing this quarter would cover what is left to the target — yours, and the team's. */}
      <PathToTarget
        deals={deals}
        categories={categories}
        categoryList={categoryList}
        period={period}
        today={today}
        judge={judge}
        who={[...(rows.includes(data.viewerId) ? [{ label: "You", target: target(data.viewerId), userId: data.viewerId }] : []), ...(team ? [{ label: teamView ? "Team" : "Everyone shown", target: teamCoverTarget }] : [])]}
      />
      {/* C-FCST-22: the quarter's largest open deals, the forecast call's review list. */}
      <KeyDeals deals={deals} categories={categories} categoryList={categoryList} period={period} today={today} judge={judge} nameOf={nameOf} />
      {/* C-FCST-21: what the deals suggest, from the team's own closed-deal odds — for you, and the team when it's shown. */}
      <SuggestedForecast
        deals={deals}
        categories={categories}
        period={period}
        judge={judge}
        who={[...(rows.includes(data.viewerId) ? [{ label: "You", userId: data.viewerId }] : []), ...(rows.length > 1 ? [{ label: teamView ? "Team" : "Everyone shown" }] : [])]}
      />
      {/* C-FCST-12: Low (Commit only), High (plus Best case) and a typed what-if, for you and the team — nothing stored. */}
      <ForecastScenarios
        deals={deals}
        categories={categories}
        period={period}
        who={[...(rows.includes(data.viewerId) ? [{ label: "You", userId: data.viewerId, target: target(data.viewerId) }] : []), ...(team ? [{ label: teamView ? "Team" : "Everyone shown", target: teamCoverTarget }] : [])]}
      />
      </>)}
      <div className="flex justify-end">
        <button
          type="button"
          onClick={() => {
            const csv = toCsv(
              rows.map((u) => {
                const m = metrics(deals, period, u);
                const t = target(u);
                const pc = pace(m.closedWon, t, period, today);
                return {
                  Person: u === data.viewerId ? "You" : nameOf(u) ?? "A rep",
                  Quarter: period,
                  "Closed won": Math.round(m.closedWon),
                  "Open closing": Math.round(m.openClosing),
                  Commit: latest(data.submissions, u, period, "commit")?.amount ?? "",
                  "Best case": latest(data.submissions, u, period, "best_case")?.amount ?? "",
                  Target: t ?? "",
                  "% of target": t ? Math.round((m.closedWon / t) * 100) : "",
                  "Pace gap": pc && pc.dayOf < pc.days ? Math.round(pc.gap) : "",
                  Coverage: (() => {
                    const c = coverage(deals, categories, period, t, today, u);
                    return !c ? "" : c.reached ? "reached" : Math.round(c.ratio! * 100) / 100;
                  })(),
                };
              }),
              ["Person", "Quarter", "Closed won", "Open closing", "Commit", "Best case", "Target", "% of target", "Pace gap", "Coverage"],
            );
            const a = document.createElement("a");
            a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
            a.download = `forecast-${period}.csv`;
            a.click();
            setTimeout(() => URL.revokeObjectURL(a.href), 1000);
          }}
          className="rounded-lg border border-default px-2 py-1 text-[11px] text-secondary hover:text-primary"
        >
          Download CSV
        </button>
      </div>
      <Attainment rows={rows} deals={deals} targets={data.targets} period={period} who={(u) => (u === data.viewerId ? "You" : nameOf(u) ?? "A rep")} />
      {/* C-DASH-06: this quarter against the last and the same quarter a year ago, printable for a leadership review. */}
      {(() => {
        const one = rows.length === 1 ? rows[0] : undefined;
        return (
          <QuarterReview
            deals={deals}
            period={period}
            today={today}
            repId={one}
            scopeLabel={one ? (one === data.viewerId ? "You" : nameOf(one) ?? "A rep") : teamView ? "Team" : "Everyone shown"}
            headline={{
              target: one ? target(one) : teamCoverTarget,
              commit: one ? latest(data.submissions, one, period, "commit")?.amount ?? null : commitTeam.submitted ? commitTeam.amount : null,
              bestCase: one ? latest(data.submissions, one, period, "best_case")?.amount ?? null : bestTeam.submitted ? bestTeam.amount : null,
            }}
          />
        );
      })()}
      {editing && (
        <div className="space-y-1.5 rounded-lg border border-default p-2 text-xs">
          <p className="font-semibold text-primary">
            {editing.col === "team_target" ? "Your team's revenue target" : editing.col === "target" ? `Target for ${editing.userId === data.viewerId ? "you" : nameOf(editing.userId) ?? "this rep"}` : `${editing.userId === data.viewerId ? "Your" : `${nameOf(editing.userId) ?? "This rep"}'s`} ${editing.col === "commit" ? "Commit" : "Best case"}`} · {period.replace("-", " ")}
          </p>
          {editing.col !== "target" && editing.col !== "team_target" && (
            <SubmissionDetail
              own={editing.userId === data.viewerId}
              sub={latest(data.submissions, editing.userId, period, editing.col)}
              moved={movement(data.submissions, editing.userId, period, editing.col)}
              m={metrics(deals, period, editing.userId)}
              target={target(editing.userId)}
              dealName={(id) => deals.find((d) => d.id === id)?.name ?? null}
            />
          )}
          {(editing.col === "target" || editing.col === "team_target" ? isManager : editing.userId === data.viewerId) ? (
            <div className="flex flex-wrap gap-2">
              <input autoFocus value={amount} onChange={(e) => setAmount(e.currentTarget.value)} inputMode="decimal" aria-label="Amount" placeholder="Amount" className="w-32 rounded-lg border border-default bg-base px-2 py-1 text-xs text-primary" />
              <button type="button" disabled={busy || saveShut} onClick={() => void save()} className="rounded-lg bg-brand px-3 py-1 font-semibold text-black disabled:opacity-50">{busy ? "Saving…" : saveHeld && !saveShut ? "Save again anyway" : "Save"}</button>
              <button type="button" onClick={() => setEditing(null)} className="px-2 text-muted hover:text-primary">Cancel</button>
              {editing.col !== "target" && editing.col !== "team_target" && (
                split ? (
                  <div className="flex w-full flex-wrap items-center gap-2" role="group" aria-label="Split by month">
                    {monthsOf(period).map((mo, i) => (
                      <label key={mo} className="flex items-center gap-1 text-secondary">
                        {monthName(mo)}
                        <input value={split[i] ?? ""} onChange={(e) => { const v = e.currentTarget.value; setSplit((s) => (s ? s.map((x, j) => (j === i ? v : x)) : s)); }} inputMode="decimal" aria-label={`${monthName(mo)} amount`} className="w-24 rounded-lg border border-default bg-base px-2 py-1 text-xs text-primary" />
                      </label>
                    ))}
                    <button type="button" onClick={() => setSplit(splitFromDeals(deals, period, editing.userId).map(String))} className="text-secondary underline-offset-2 hover:text-primary hover:underline">Fill from my open deals&apos; close dates</button>
                    <button type="button" onClick={() => setSplit(null)} className="text-muted hover:text-primary">Don&apos;t split</button>
                    <span className="w-full text-[11px] text-muted">The three months must add up to the amount.</span>
                  </div>
                ) : (
                  <button type="button" onClick={() => setSplit(["", "", ""])} className="text-secondary underline-offset-2 hover:text-primary hover:underline">Split by month…</button>
                )
              )}
            </div>
          ) : (
            <button type="button" onClick={() => setEditing(null)} className="text-muted hover:text-primary">Close</button>
          )}
          {saveHeld && held && held.read === "failed" && (
            <LoadFailedLine onRetry={() => judgeUnknown(held.sent)} className="w-full text-[11px] text-amber-700 dark:text-amber-300">
              {held.sent.isTarget
                ? "The server did not answer, so this target may have been saved, and the forecast could not be read again. Saving it again anyway sets the same target, so nothing is counted twice."
                : "The server did not answer, so this may have been saved, and the forecast could not be read again. Save waits, because pressing it again would add this amount twice if it went."}
            </LoadFailedLine>
          )}
          {saveHeld && held && held.read !== "failed" && (
            <p role="status" className="w-full text-[11px] text-amber-700 dark:text-amber-300">
              {held.read === "absent"
                ? "The server did not answer, and this amount is not in the forecast read again, so it was probably not saved. Press Save again anyway to save it."
                : "The server did not answer, so this target may have been saved. The forecast was read again: check it. Saving it again anyway sets the same target, so nothing is counted twice."}
            </p>
          )}
        </div>
      )}
      {/* Outside the editor: a save that closes it can still say what happened after (cross-exam round 33, D2). */}
      {msg && <p role="status" className="text-xs text-amber-700 dark:text-amber-300">{msg}</p>}
      {/* C-FCST-17: renewals and retention for the quarter, once deals are typed as renewals (0476). */}
      <RenewalForecastPanel deals={deals} period={period} today={today} />
      <p className="text-[11px] text-muted">
        Closed won counts deals by when they were marked won; open closing by their expected close date. Each submission is
        kept, so last quarter&apos;s accuracy compares the Commit standing at its end with what actually closed (on target: 85–115%).
      </p>
    </section>
  );
}

/**
 * One submitted number, opened (Gong F22.3, F22.6): when it was submitted, the open deals behind it at that moment, how it
 * moved since the one before (amount, deals in and out), and progress to target. A deal the reader can't see is counted,
 * not named.
 */
function SubmissionDetail({ own, sub, moved, m, target, dealName }: {
  own: boolean;
  sub: Submission | null;
  moved: ReturnType<typeof movement>;
  m: ReturnType<typeof metrics>;
  target: number | null;
  dealName: (id: string) => string | null;
}) {
  const names = (ids: string[]) => {
    const named = ids.map(dealName).filter((n): n is string => !!n);
    const rest = ids.length - named.length;
    return [...named, ...(rest ? [`${rest} more`] : [])].join(", ");
  };
  return (
    <div className="space-y-1 text-secondary">
      <p>
        {own ? "Your open" : "Open"} deals expected to close this quarter: {money(m.openClosing)}; closed won so far: {money(m.closedWon)}
        {target ? ` (${Math.round((m.closedWon / target) * 100)}% of the ${money(target)} target)` : ""}.
      </p>
      {sub ? (
        <>
          {sub.months?.length === 3 ? (
            <p>By month: {monthsOf(sub.period).map((mo, i) => `${monthName(mo)} ${money(sub.months![i]!)}`).join(" · ")}.</p>
          ) : null}
          <p>Submitted {new Date(sub.createdAt).toLocaleString()} with {behind(sub)} open deal{behind(sub) === 1 ? "" : "s"} behind it{sub.deals?.length ? `${(sub.dealsTotal ?? 0) > sub.deals.length ? `, the ${sub.deals.length} largest listed` : ""}: ${names(sub.deals.map((d) => d.id))}` : ""}.</p>
          {moved ? (
            <p>
              Since {new Date(moved.since).toLocaleDateString()}: {Math.abs(moved.change) < 0.5 ? "no change" : `${moved.change > 0 ? "up" : "down"} ${money(Math.abs(moved.change))}`}
              {moved.added.length ? `; in: ${names(moved.added)}` : ""}{moved.dropped.length ? `; out: ${names(moved.dropped)}` : ""}.
            </p>
          ) : null}
        </>
      ) : (
        <p>Not submitted yet.</p>
      )}
    </div>
  );
}

/** 'YYYY-MM' → "Oct" (UTC, so the month never shifts with the viewer's time zone). */
/**
 * The board by region or product line (C-FCST-05): the quarter's closed won and open closing per group, and what the
 * deals marked Commit and Best case add up to — the deals' own categories; people's submitted numbers aren't split by
 * group, so they aren't shown here. Deals with no value set form a "Not set" row, so the rows add up to the board.
 */
function GroupTable({ kind, rows, share }: { kind: GroupKind; rows: ReturnType<typeof groupRollUp>; share: boolean }) {
  const word = GROUP_WORD[kind];
  if (rows.length === 0) return <p className="text-xs text-secondary">No deal closed or is expected to close in this quarter.</p>;
  const total = rows.reduce((t, r) => ({ won: t.won + r.closedWon, open: t.open + r.openClosing, commit: t.commit + r.commit, best: t.best + r.bestCase }), { won: 0, open: 0, commit: 0, best: 0 });
  const onlyNotSet = rows.length === 1 && rows[0]!.group === NOT_SET;
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[36rem] text-left text-xs">
        <thead className="text-[10px] uppercase tracking-wide text-muted">
          <tr>
            <th className="px-2 py-1.5 font-medium">{word}</th>
            <th className="px-2 py-1.5 text-right font-medium" title="Won deals that closed in this quarter">Closed won</th>
            <th className="px-2 py-1.5 text-right font-medium" title="Open deals expected to close in this quarter">Open closing</th>
            <th className="px-2 py-1.5 text-right font-medium" title="Open deals closing this quarter marked Commit">Marked Commit</th>
            <th className="px-2 py-1.5 text-right font-medium" title="Open deals closing this quarter marked Best case">Marked Best case</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.group} className="border-t border-default">
              <td className={`px-2 py-1.5 ${r.group === NOT_SET ? "italic text-secondary" : "text-primary"}`}>{r.group}</td>
              <td className="px-2 py-1.5 text-right tabular-nums text-primary">{money(r.closedWon)}<span className="block text-[10px] text-muted">{r.wonCount} deal{r.wonCount === 1 ? "" : "s"}</span></td>
              <td className="px-2 py-1.5 text-right tabular-nums text-secondary">
                {money(r.openClosing)}
                <span className="block text-[10px] text-muted">{r.openCount} deal{r.openCount === 1 ? "" : "s"}{r.unpriced ? ` · ${r.unpriced} unpriced` : ""}</span>
              </td>
              <td className="px-2 py-1.5 text-right tabular-nums text-secondary">{money(r.commit)}</td>
              <td className="px-2 py-1.5 text-right tabular-nums text-secondary">{money(r.bestCase)}</td>
            </tr>
          ))}
          {rows.length > 1 && (
            <tr className="border-t-2 border-default font-semibold">
              <td className="px-2 py-1.5 text-primary">All</td>
              <td className="px-2 py-1.5 text-right tabular-nums text-primary">{money(total.won)}</td>
              <td className="px-2 py-1.5 text-right tabular-nums text-secondary">{money(total.open)}</td>
              <td className="px-2 py-1.5 text-right tabular-nums text-secondary">{money(total.commit)}</td>
              <td className="px-2 py-1.5 text-right tabular-nums text-secondary">{money(total.best)}</td>
            </tr>
          )}
        </tbody>
      </table>
      <p className="mt-1 text-[10px] text-muted">
        {onlyNotSet ? `No deal here has a ${word.toLowerCase()} yet: open a deal and set it, beside Source. ` : ""}
        {share ? "Your share of each deal. " : ""}Submitted Commit and Best case numbers are per person, so they show under Person.
      </p>
    </div>
  );
}

function monthName(ym: string): string {
  return new Date(Date.UTC(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)) - 1, 1)).toLocaleString("en-US", { month: "short", timeZone: "UTC" });
}

/**
 * Attainment over the last four quarters and this one so far (revenue Phase 13a; Gong F23.7): closed won ÷ target, per
 * person — C-FCST-26: shaded as a heat map of the team, darker the nearer the target. A quarter with no target is
 * left unshaded and shows what was closed won, never painted as a miss.
 */
const HEAT = ["bg-brand/5", "bg-brand/20", "bg-brand/40", "bg-brand/70 font-semibold"];
function Attainment({ rows, deals, targets, period, who }: { rows: string[]; deals: FDeal[]; targets: Array<{ userId: string; period: string; amount: number; team?: boolean }>; period: string; who: (u: string) => string }) {
  const quarters = [4, 3, 2, 1, 0].map((k) => shiftPeriod(period, -k));
  const any = rows.some((u) => attainment(deals, targets, u, quarters).some((q) => q.target !== null || q.won > 0));
  if (!any) return null;
  return (
    <details className="text-xs">
      <summary className="cursor-pointer text-[11px] font-semibold text-secondary">Attainment heat map — last four quarters and this one so far</summary>
      <div className="mt-1 overflow-x-auto">
        <table className="w-full min-w-[36rem] text-left">
          <thead className="text-[10px] uppercase tracking-wide text-muted">
            <tr>
              <th className="px-2 py-1 font-medium">Person</th>
              {quarters.map((q) => <th key={q} className="px-2 py-1 text-right font-medium">{q.replace("-", " ")}{q === period ? " (so far)" : ""}</th>)}
            </tr>
          </thead>
          <tbody>
            {rows.map((u) => (
              <tr key={u} className="border-t border-default">
                <td className="px-2 py-1 text-primary">{who(u)}</td>
                {attainment(deals, targets, u, quarters).map((q) => {
                  const band = heatBand(q.pct);
                  return (
                    <td key={q.period} data-heat={band ?? ""} className={`px-2 py-1 text-right tabular-nums ${band !== null ? HEAT[band] : ""}`} title={`Closed won ${money(q.won)}${q.target ? ` of a ${money(q.target)} target${band !== null ? ` · ${HEAT_BANDS[band]}` : ""}` : ", no target set"}`}>
                      {q.pct !== null ? <span className="text-primary">{q.pct}%</span> : <span className="text-muted">{q.won > 0 ? money(q.won) : "—"}</span>}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-1 flex flex-wrap items-center gap-2 text-[10px] text-muted">
        {HEAT_BANDS.map((b, i) => <span key={b} className="inline-flex items-center gap-1"><span className={`inline-block h-2.5 w-4 rounded ${HEAT[i]}`} aria-hidden />{b}</span>)}
      </p>
      <p className="mt-1 text-[10px] text-muted">A quarter with no target shows what was closed won, not a percentage.</p>
    </details>
  );
}

/** C-FCST-23: the forecast alerts, each in words with its number; nothing shown when none is raised. */
function ForecastAlerts({ alerts, who }: { alerts: ForecastAlert[]; who: (userId: string) => string }) {
  if (alerts.length === 0) return null;
  const words = (a: ForecastAlert) =>
    a.kind === "behind_pace"
      ? `${who(a.userId)}: ${money(a.behind)} behind pace (a straight line to the target would be at ${money(a.expected)} today)`
      : a.kind === "pipeline_short"
        ? `${who(a.userId)}: ${money(a.remaining)} still needed, ${money(a.open)} open closing this quarter — ${money(a.needed)} more pipeline needed`
        : `${a.count} ${a.count === 1 ? "renewal is" : "renewals are"} past the close date and still open`;
  return (
    <section aria-label="Forecast alerts" className="rounded-xl border border-amber-500/40 bg-amber-500/5 p-3">
      <p className="text-xs font-semibold text-amber-700 dark:text-amber-300">Forecast alerts</p>
      <ul className="mt-1 list-disc space-y-0.5 pl-5 text-xs text-primary">
        {alerts.map((a, i) => <li key={i}>{words(a)}</li>)}
      </ul>
    </section>
  );
}

/** 0559: the open deals behind a submitted number. A snapshot past 500 keeps the largest 500 and the true count. */
function behind(sub: { deals?: unknown[]; dealsTotal?: number | null }): number {
  return Math.max(sub.dealsTotal ?? 0, sub.deals?.length ?? 0);
}
