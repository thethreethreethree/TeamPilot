"use client";

import { useEffect, useState, useCallback, useRef } from "react";
import TopBar from "@/components/layout/TopBar";
import FinanceNav from "@/components/finance/FinanceNav";
import FinanceNotSetUp from "@/components/finance/FinanceNotSetUp";
import { formatMoney, parseMoneyInput } from "@/lib/finance/format";
import { useToast } from "@/components/ui/toast";
import { Plus, TrendingDown } from "lucide-react";
import { accountsFrom } from "@/lib/finance/accountsFrom";
import FinanceLoadFailed from "@/components/finance/FinanceLoadFailed";
import { getJson, ServerSaid } from "@/lib/finance/getJson";
import { loadErrorSuffix } from "@/lib/finance/loadErrorText";
import { sendJson, UNSURE_TITLE } from "@/lib/http/fetchJson";
import { useLoadFailure } from "@/lib/finance/useLoadFailure";
import FinanceStaleNotice from "@/components/finance/FinanceStaleNotice";
import LoadFailedLine from "@/components/ui/LoadFailedLine";
import { useLatestOnly, SUPERSEDED } from "@/lib/hooks/useLatestOnly";

type Account = { id: string; code: string; name: string; type: string };
type Dim = { id: string; code: string; name: string };
type Budget = { id: string; name: string; fiscal_year: number; granularity: string; status: string };
type VarRow = { budget_line_id: string; code: string; account_name: string; type: string; cost_center_id: string | null; period_index: number; budget: number; actual: number; variance_pct: number | null; is_alert: boolean | null; alert_threshold_pct: number | null };
type Runway = { cash_on_hand: number; monthly_burn: number; runway_months: number | null };
const money = formatMoney;
const Q = ["Year", "Q1", "Q2", "Q3", "Q4"];

export default function BudgetsPage() {
  const toast = useToast();
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [costCenters, setCostCenters] = useState<Dim[]>([]);
  const [budgets, setBudgets] = useState<Budget[]>([]);
  const [sel, setSel] = useState<string | null>(null);
  const [lines, setLines] = useState<VarRow[]>([]);
  // From picking a budget until its lines answer, the list says it is loading, so another budget's lines never
  // sit under this one's name and "No budget lines yet" is never shown for lines that simply have not arrived.
  const [linesLoading, setLinesLoading] = useState(false);
  // The lines for the picked budget could not be read. Said in place of the list, never drawn as "no lines yet",
  // which would invite entering the same targets a second time.
  const [linesFailed, setLinesFailed] = useState(false);
  // The route's own sentence when it refused the read ("You do not have access to this."); null for a bare failure
  // (supervisor round 6: a refused refresh said only that it did not finish).
  const [linesReason, setLinesReason] = useState<string | null>(null);
  // The company's variance threshold as stored (null until read); `pctDraft` is what the field shows while editing.
  const [alertPct, setAlertPct] = useState<number | null>(null);
  const [pctDraft, setPctDraft] = useState("");
  const [pctError, setPctError] = useState<string | null>(null);
  // A threshold save with no answer whose read failed: Try again reads it in place and settles the line, where
  // reloading the page threw away the budget name, line and amount typed below (sweep 2026-12-25).
  const [pctRetry, setPctRetry] = useState<null | (() => Promise<void>)>(null);
  // The Try again whose read failed again: its line then says so, where the same sentence came back (review round 42).
  const [pctStillFor, setPctStillFor] = useState<null | (() => Promise<void>)>(null);
  const [pctRetrying, setPctRetrying] = useState(false);
  const runPctRetry = async () => {
    if (!pctRetry || pctRetrying) return;
    setPctRetrying(true);
    try {
      await pctRetry();
    } finally {
      setPctRetrying(false);
    }
  };
  const [runway, setRunway] = useState<Runway | null>(null);
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  // A failed load is "couldn't load", not "not set up" (2026-11-23; see accountsFrom / FinanceLoadFailed).
  const [loadFailed, setLoadFailed] = useState(false);
  // A load that fails after the first keeps the page and says so in a lasting notice (useLoadFailure).
  const [staleNote, setStaleNote] = useState<string | null>(null);
  const loadFailure = useLoadFailure(loaded, setStaleNote, setLoadFailed);

  // Only the newest load counts (supervisor 2026-12-24): a Try again that lands after a newer refresh neither sets
  // its older data nor clears the notice over data that may be out of date.
  const latest = useLatestOnly();
  const load = useCallback(async () => {
    const isLatest = latest();
    try {
      setLoadFailed(false);
      const [a, dim, b, rw] = await Promise.all([
        getJson("/api/finance/accounts"),
        getJson("/api/finance/dimensions"),
        getJson("/api/finance/budgets"),
        getJson("/api/finance/runway"),
      ]);
      if (!isLatest()) return SUPERSEDED;
      setAccounts(accountsFrom(a));
      setCostCenters(dim.costCenters ?? []);
      setBudgets(b.budgets ?? []);
      const stored = typeof b.varianceAlertPct === "number" ? b.varianceAlertPct : null;
      setAlertPct(stored);
      setPctDraft(stored == null ? "" : String(stored));
      setRunway(rw.runway ?? null);
      setStaleNote(null);
      return true;
    } catch (e) {
      if (!isLatest()) return SUPERSEDED;
      loadFailure(e);
      return false;
    } finally {
      if (isLatest()) setLoaded(true);
    }
  }, [loadFailure, latest]);
  useEffect(() => { void load(); }, [load]);

  // Switching budgets starts a read; only the newest may land, or one budget's lines show under another's name.
  const linesSeq = useRef(0);
  const loadLines = useCallback(async (id: string) => {
    const seq = ++linesSeq.current;
    // getJson throws on a non-2xx: a failed read is said, never drawn as a budget with no lines (review 2026-12-14).
    try {
      const r = await getJson(`/api/finance/budgets/${id}`);
      if (seq !== linesSeq.current) return SUPERSEDED;
      setLinesLoading(false);
      setLinesFailed(false);
      setLines(r.lines ?? []);
    } catch (e) {
      if (seq !== linesSeq.current) return SUPERSEDED;
      setLinesLoading(false);
      setLinesReason(e instanceof ServerSaid ? e.message : null);
      // A refresh after saving a line keeps the lines already shown under a lasting notice; a first read says so in
      // place of the list. No toast: it said "Couldn't load this budget" over a budget that was on screen (supervisor
      // 2026-12-24), beside the notice that replaced it.
      setLinesFailed(true);
    }
  }, []);
  useEffect(() => {
    if (sel) {
      setLines([]);
      setLinesFailed(false);
      setLinesLoading(true);
      void loadLines(sel);
    } else {
      setLinesLoading(false);
      setLinesFailed(false);
      linesSeq.current++; // a read still in flight for the last budget must not land after the selection is cleared
      setLines([]);
    }
  }, [sel, loadLines]);

  // An empty field is not 0% (that would flag every line), and a save that failed must not look saved: either way
  // the field goes back to the stored value and says why (review 2026-12-15).
  const saveAlertPct = async () => {
    if (alertPct == null) return;
    const text = pctDraft.trim();
    const pct = Number(text);
    if (text === String(alertPct)) return;
    setPctRetry(null);
    if (!text || !Number.isFinite(pct) || pct < 0 || pct > 100) {
      setPctDraft(String(alertPct));
      setPctError("Enter a percentage from 0 to 100. The threshold is unchanged.");
      return;
    }
    const res = await sendJson("/api/finance/budgets", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ varianceAlertPct: pct }),
    });
    if (res.unknown) {
      // No answer: the threshold may have changed. "It's still N%" would be a guess, so the saved value is read again
      // and shown, with the lines whose badges depend on it.
      // Only a read that worked may be called the saved value (supervisor round 35).
      const readLine = "The server did not answer, so the threshold may have been saved. What is shown is the saved value, read again.";
      const failedLine = "The server did not answer, so the threshold may have been saved, and it could not be read again. Press Try again to read it, and see the saved value.";
      const read = await load();
      if (sel) void loadLines(sel);
      if (read === true) {
        setPctError(readLine);
        return;
      }
      setPctError(failedLine);
      const run = async () => {
        if ((await load()) !== true) {
          setPctStillFor(() => run);
          return setPctError(failedLine);
        }
        if (sel) void loadLines(sel);
        setPctRetry(null);
        setPctError(readLine);
      };
      setPctRetry(() => run);
      return;
    }
    if (!res.ok) {
      setPctDraft(String(alertPct));
      setPctError(`Couldn't save the threshold${res.j?.error ? ` (${res.j.error})` : ""}. It's still ${alertPct}%.`);
      return;
    }
    setAlertPct(pct);
    setPctDraft(String(pct));
    // Reload the LINES, not the budget list — is_alert is computed per line by the view, so refreshing the wrong
    // query would leave the badges showing the old threshold.
    if (sel) void loadLines(sel);
  };

  const plAccounts = accounts.filter((a) => a.type === "revenue" || a.type === "expense");
  const ccName = (id: string | null) => (id ? costCenters.find((c) => c.id === id)?.name ?? "—" : "(company-wide)");

  const [bName, setBName] = useState("");
  const [bYear, setBYear] = useState(String(new Date().getFullYear()));
  const createBudget = async () => {
    if (!bName || !bYear) return;
    setBusy(true);
    const sentName = bName;
    const res = await sendJson("/api/finance/budgets", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: bName, fiscalYear: Number(bYear) }),
    });
    const j = res.j;
    setBusy(false);
    // Only a box still holding the name sent is cleared: a name typed while it saved stays (sweep 2026-12-25).
    if (res.ok) { setBName((v) => (v === sentName ? "" : v)); toast.success("Budget created"); await load(); setSel(j.id); }
    else { if (res.unknown) await load(); toast.error(res.unknown ? UNSURE_TITLE : "Couldn't create budget", j?.error ?? ""); }
  };

  const [lAcct, setLAcct] = useState("");
  const [lCc, setLCc] = useState("");
  const [lQ, setLQ] = useState("1");
  const [lAmt, setLAmt] = useState("");
  const addLine = async () => {
    if (!sel || !lAcct || !lAmt) { toast.error("Pick an account, quarter, and amount"); return; }
    setBusy(true);
    const sentAmt = lAmt;
    const res = await sendJson(`/api/finance/budgets/${sel}`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ accountId: lAcct, costCenterId: lCc || undefined, periodIndex: Number(lQ), amount: parseMoneyInput(lAmt) }),
    });
    const j = res.j;
    setBusy(false);
    // Only a box still holding the amount sent is cleared: an amount typed while it saved stays (sweep 2026-12-25).
    if (res.ok) { setLAmt((v) => (v === sentAmt ? "" : v)); toast.success("Budget line saved"); void loadLines(sel); }
    else { if (res.unknown) void loadLines(sel); toast.error(res.unknown ? UNSURE_TITLE : "Couldn't save line", j?.error ?? ""); }
  };

  if (loadFailed) return <FinanceLoadFailed feature="Budgeting" reason={staleNote} />;

  if (loaded && accounts.length === 0)
    return (
      <div className="min-h-screen bg-base">
        <TopBar title="Budgeting & Forecasting" subtitle="Budgets, variance, and runway" />
        <FinanceNav />
        <FinanceNotSetUp feature="Budgeting" />
      </div>
    );

  // Until the first answer the page says it is loading: drawn early, its empty lists and zero totals would claim there
  // is nothing here for the moment before the data lands (finance review 2026-12-24).
  if (!loaded)
    return (
      <div className="min-h-screen bg-base">
        <TopBar title="Budgeting & Forecasting" subtitle="Budgets, variance, and runway" />
        <FinanceNav />
        <p role="status" className="p-4 md:p-6 max-w-5xl mx-auto text-xs text-muted">Loading Budgeting…</p>
      </div>
    );

  return (
    <div className="min-h-screen bg-base">
      <TopBar title="Budgeting & Forecasting" subtitle="Budgets, variance, and runway" />
      <FinanceNav />
      <FinanceStaleNotice reason={staleNote} onRetry={() => load()} />
      <div className="p-4 md:p-6 space-y-6 max-w-5xl mx-auto">
        {/* Runway */}
        <section className="glass-card p-5">
          <div className="flex items-center gap-2 mb-1">
            <TrendingDown className="w-4 h-4 text-brand" />
            <h2 className="text-sm font-semibold text-primary">Runway</h2>
          </div>
          {runway ? (
            <div className="flex flex-wrap gap-6 mt-2">
              <div><p className="text-[10px] uppercase tracking-wider text-muted">Cash on hand</p><p className="text-xl font-bold text-emerald-400">{money(runway.cash_on_hand)}</p></div>
              <div><p className="text-[10px] uppercase tracking-wider text-muted">Monthly burn (3-mo avg)</p><p className="text-xl font-bold text-secondary">{money(runway.monthly_burn)}</p></div>
              <div><p className="text-[10px] uppercase tracking-wider text-muted">Runway</p><p className="text-xl font-bold text-primary">{runway.runway_months == null ? "∞ (profitable)" : `${runway.runway_months} mo`}</p></div>
            </div>
          ) : <p className="text-xs text-muted">Post some entries to compute runway.</p>}
          <p className="text-[11px] text-muted mt-2">Cash = bank-linked accounts and 1000 Cash (the same cash as the KPI strip); burn = (expense − revenue) over the last 3 months ÷ 3. A projection, not a booked figure.</p>
        </section>

        {/* Budgets */}
        <section className="glass-card p-5">
          <h2 className="text-sm font-semibold text-primary mb-3">Budgets</h2>
          <div className="flex flex-wrap gap-2 mb-3">
            {budgets.map((b) => (
              <button key={b.id} onClick={() => setSel(sel === b.id ? null : b.id)} className={`text-xs px-3 py-1.5 rounded-lg border ${sel === b.id ? "border-brand text-primary bg-brand/10" : "border-default text-muted hover:text-secondary"}`}>{b.name} · {b.fiscal_year}</button>
            ))}
          </div>
          <div className="flex gap-2">
            <input aria-label="Budget name" value={bName} onChange={(e) => setBName(e.target.value)} placeholder="Budget name (e.g. FY2026 plan)" className="flex-1 bg-surface rounded-lg px-2 py-2 text-sm text-primary border border-default" />
            <input aria-label="Year" value={bYear} onChange={(e) => setBYear(e.target.value)} inputMode="numeric" placeholder="Year" className="w-20 bg-surface rounded-lg px-2 py-2 text-sm text-primary border border-default" />
            <button onClick={createBudget} disabled={busy} className="inline-flex items-center gap-1 px-3 py-2 rounded-lg bg-brand text-black text-sm font-medium disabled:opacity-60"><Plus className="w-4 h-4" /> New</button>
          </div>
        </section>

        {/* Selected budget: add line + variance */}
        {sel && (
          <section className="glass-card p-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-primary">Budget lines &amp; variance</h2>
              {/* The threshold existed as a settings column since 0149 and did NOTHING — nothing wrote it and
                  nothing read it. Dead config is worse than an absent feature: it IMPLIES a working control. */}
              <label className="text-xs text-muted">
                Flag when off plan by more than{" "}
                <input
                  aria-label="Variance alert threshold, percent"
                  value={pctDraft}
                  disabled={alertPct == null}
                  onChange={(e) => { setPctDraft(e.target.value); setPctError(null); setPctRetry(null); }}
                  onBlur={() => void saveAlertPct()}
                  onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
                  inputMode="decimal"
                  className="w-12 rounded border border-default bg-surface px-1 py-0.5 text-center text-xs text-primary disabled:opacity-50"
                />{" "}
                %
              </label>
              {pctError && (
                <p role="alert" className="w-full text-right text-xs text-red-400">
                  {pctError}
                  {pctRetry && (
                    <>
                      {pctStillFor === pctRetry && " It still did not load."}{" "}
                      <button type="button" onClick={() => void runPctRetry()} disabled={pctRetrying} className="underline disabled:opacity-50">
                        {pctRetrying ? "Reading…" : "Try again"}
                      </button>
                    </>
                  )}
                </p>
              )}
            </div>
            <div className="grid grid-cols-2 md:grid-cols-5 gap-2 mb-4">
              <select aria-label="Account" value={lAcct} onChange={(e) => setLAcct(e.target.value)} className="bg-surface rounded-lg px-2 py-2 text-sm text-primary border border-default">
                <option value="">Account…</option>
                {plAccounts.map((a) => (<option key={a.id} value={a.id}>{a.code} {a.name}</option>))}
              </select>
              <select aria-label="Cost center" value={lCc} onChange={(e) => setLCc(e.target.value)} className="bg-surface rounded-lg px-2 py-2 text-sm text-primary border border-default">
                <option value="">Company-wide</option>
                {costCenters.map((c) => (<option key={c.id} value={c.id}>{c.code} {c.name}</option>))}
              </select>
              <select aria-label="Quarter" value={lQ} onChange={(e) => setLQ(e.target.value)} className="bg-surface rounded-lg px-2 py-2 text-sm text-primary border border-default">
                <option value="0">Whole year</option>
                <option value="1">Q1</option><option value="2">Q2</option><option value="3">Q3</option><option value="4">Q4</option>
              </select>
              <input aria-label="Budget amount" value={lAmt} onChange={(e) => setLAmt(e.target.value)} inputMode="decimal" placeholder="Budget amount" className="bg-surface rounded-lg px-2 py-2 text-sm text-primary border border-default" />
              <button onClick={addLine} disabled={busy} className="inline-flex items-center justify-center gap-1 px-3 py-2 rounded-lg bg-brand text-black text-sm font-medium disabled:opacity-60"><Plus className="w-4 h-4" /> Save line</button>
            </div>
            {/* A refresh after saving a line that fails keeps the lines shown; this stays until a read succeeds, where the
                toast it replaced faded in six seconds (cross-examination 2026-12-24). */}
            {linesFailed && lines.length > 0 && !linesLoading && (
              <LoadFailedLine
                onRetry={() => loadLines(sel)}
                className="mb-2 text-xs text-amber-700 dark:text-amber-300"
              >
                {linesReason ? `${linesReason} ` : "The last refresh of these lines did not finish. "}What is shown is from the last load and may be out of date.
              </LoadFailedLine>
            )}
            {linesLoading ? (
              <p role="status" className="text-xs text-muted">Loading this budget&apos;s lines…</p>
            ) : linesFailed && lines.length === 0 ? (
              <LoadFailedLine onRetry={() => { setLinesFailed(false); setLinesLoading(true); void loadLines(sel); }} className="text-xs text-red-500">
                Couldn&apos;t load this budget&apos;s lines{loadErrorSuffix(linesReason, "this budget's lines")}. Add targets once they have loaded.
              </LoadFailedLine>
            ) : lines.length === 0 ? (
              <p className="text-xs text-muted">No budget lines yet. Add a target above; actuals fill in from posted, tagged entries.</p>
            ) : (
              <div className="overflow-x-auto"><table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-default text-muted text-xs uppercase tracking-wider">
                    <th className="text-left pb-2 pr-3">Account</th>
                    <th className="text-left pb-2 pr-3">Cost center</th>
                    <th className="text-left pb-2 pr-3">Period</th>
                    <th className="text-right pb-2 pr-3">Budget</th>
                    <th className="text-right pb-2 pr-3">Actual</th>
                    <th className="text-right pb-2">Variance</th>
                    <th className="text-right pb-2 pl-3">Alert</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-default">
                  {lines.map((r) => {
                    const v = Number(r.actual) - Number(r.budget);
                    // Over-budget on an expense is bad; under-budget on revenue is bad.
                    const bad = r.type === "revenue" ? v < 0 : v > 0;
                    return (
                      <tr key={r.budget_line_id}>
                        <td className="py-2 pr-3 text-secondary"><span className="font-mono text-muted text-xs mr-1">{r.code}</span>{r.account_name}</td>
                        <td className="py-2 pr-3 text-muted text-xs">{ccName(r.cost_center_id)}</td>
                        <td className="py-2 pr-3 text-muted text-xs">{Q[r.period_index] ?? `M${r.period_index}`}</td>
                        <td className="py-2 pr-3 text-right font-mono text-secondary">{money(r.budget)}</td>
                        <td className="py-2 pr-3 text-right font-mono text-secondary">{money(r.actual)}</td>
                        <td className={`py-2 text-right font-mono ${bad ? "text-red-400" : "text-emerald-400"}`}>{v >= 0 ? "+" : ""}{money(v)}</td>
                        {/* 0182 — the THRESHOLD breach, not merely the direction. A line can be over budget
                            by £3 and that is not news. is_alert is direction-aware: an expense breaches by
                            going OVER, a revenue line by coming in UNDER. An alert that fired on a month the
                            company BEAT its sales target is one people stop reading. */}
                        <td className="py-2 pl-3 text-right">
                          {r.is_alert ? (
                            <span className="rounded-full bg-red-100 px-2 py-0.5 text-xs text-red-800">
                              {r.variance_pct != null ? `${Math.abs(Number(r.variance_pct)).toFixed(0)}% off` : "Off plan"}
                            </span>
                          ) : r.budget === 0 ? (
                            // A percentage of a zero budget is UNDEFINED, not 0. Rendering "0% off" here would
                            // classify a line that spent £40,000 against no budget as perfectly on plan.
                            <span className="text-xs text-muted" title="No budget was set for this line, so there is no percentage to be off by.">
                              No budget
                            </span>
                          ) : (
                            <span className="text-xs text-muted">—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table></div>
            )}
          </section>
        )}
      </div>
    </div>
  );
}
