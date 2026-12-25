"use client";

import { useEffect, useState, useCallback } from "react";
// The pay date starts on the company's finance day, the day the ledger dates entries by. Payroll posts by entry_date
// into an accounting PERIOD, so a default a day off near month end would book the run in the wrong month.
import { useCompanyDayField } from "@/lib/finance/useCompanyDay";
import TopBar from "@/components/layout/TopBar";
import FinanceNav from "@/components/finance/FinanceNav";
import FinanceLoadFailed from "@/components/finance/FinanceLoadFailed";
import { formatMoney, parseMoneyInput } from "@/lib/finance/format";
import { findOpenPeriodContaining } from "@/lib/finance/periodSelection";
import { useToast } from "@/components/ui/toast";
import { Users, Plus } from "lucide-react";
import { sendJson, jsonNamingRefusal, readAgainShows, UNSURE_TITLE } from "@/lib/http/fetchJson";
import { useBusyLatch } from "@/lib/hooks/useSubmitLatch";
import { loadErrorSuffix } from "@/lib/finance/loadErrorText";
import { useLoadFailure, useRefusedLoad } from "@/lib/finance/useLoadFailure";
import LoadFailedLine from "@/components/ui/LoadFailedLine";
import { useLatestOnly, SUPERSEDED } from "@/lib/hooks/useLatestOnly";

/**
 * Payroll (0167) — record what your provider computed, post it to the ledger.
 *
 * THE HEADLINE FIGURE IS TOTAL COST OF EMPLOYMENT, NOT GROSS.
 *
 * Gross is what the employee's contract says. It is not what the employee costs. Employer taxes and
 * employer-paid benefits sit ON TOP of gross, and the difference is routinely 15–30%. A payroll screen
 * that leads with gross quietly teaches the reader that salary IS cost — and every hiring decision,
 * project quote and margin calculation made on that belief is wrong in the direction that flatters the
 * business.
 *
 * So this page shows gross, employer cost, and TOTAL — with total as the number in the largest type. It
 * is the only figure on the page that answers "what did this month of employing people actually cost us?"
 *
 * The form also refuses to derive a missing figure. If gross ≠ net + withholdings, that is not a gap to
 * fill in — it is a signal that a column was misread on import, and filling it in would post a balanced,
 * wrong entry that nothing downstream would ever catch.
 */

type Run = {
  id: string;
  provider: string | null;
  period_start: string;
  period_end: string;
  pay_date: string;
  gross: number;
  withholdings: number;
  net_pay: number;
  employer_tax: number;
  benefits: number;
  headcount: number | null;
  status: string;
};
type Period = { id: string; status: string; start_date: string; end_date: string };

export default function PayrollPage() {
  // A create runs once: a double-click no longer makes two (2026-12-15).
  const latch = useBusyLatch();
  const toast = useToast();
  // A failed load is "couldn't load", not "not set up" (2026-11-23; see FinanceLoadFailed).
  const [loadFailed, setLoadFailed] = useState(false);
  const [runs, setRuns] = useState<Run[]>([]);
  const [periods, setPeriods] = useState<Period[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  // A load that fails after the first keeps what is on screen under the banner (useLoadFailure).
  const loadFailure = useLoadFailure(loaded, setLoadError, setLoadFailed);
  const refused = useRefusedLoad(loaded, setLoadError);
  const [busy, setBusy] = useState<string | null>(null);

  const [gross, setGross] = useState("");
  const [net, setNet] = useState("");
  const [wh, setWh] = useState("");
  const [etax, setEtax] = useState("");
  const [payDate, setPayDate] = useCompanyDayField();
  // A run whose record got no answer and is not in the runs read again: while the boxes hold what was sent, Record
  // turns into "Record again anyway" when the runs were read and do not show it, and waits with Try again when they
  // could not be read, so one press cannot record it twice by accident and the same true run can still be recorded
  // without typing a wrong figure (supervisor round 39, broken 2). `read`: whether that read worked; `before`: how many
  // matching runs were listed before the press.
  type SentRun = { payDate: string; gross: string; net: string; wh: string; etax: string };
  const [held, setHeld] = useState<{ sent: SentRun; read: boolean; before: number } | null>(null);
  const isHeld =
    held !== null &&
    held.sent.payDate === payDate &&
    held.sent.gross === gross &&
    held.sent.net === net &&
    held.sent.wh === wh &&
    held.sent.etax === etax;

  // Only the newest load counts: the banner's Try again can overlap a refresh after an action, and an older answer must
  // neither set its data nor clear the banner over data that may be out of date.
  const latest = useLatestOnly();
  const load = useCallback(async () => {
    const isLatest = latest();
    try {
      const [r, p] = await Promise.all([
        fetch("/api/finance/payroll").then(jsonNamingRefusal),
        fetch("/api/finance/periods").then(jsonNamingRefusal),
      ]);
      if (!isLatest()) return SUPERSEDED;
      // A failed periods read would leave no open period, and the post button would say "No open period for this
      // pay date" — a false instruction to go open one. It is a load failure (review 2026-12-14).
      if (r.error || p.error || !Array.isArray(p.periods)) {
        refused(r.error || p.error || "Couldn't load the accounting periods.");
        return;
      }
      setLoadError(null);
      setLoaded(true);
      setRuns(r.runs ?? []);
      setPeriods(p.periods.filter((x: Period) => x.status === "open"));
    } catch (e) {
      // A failure of a read a newer one has replaced is not this page's state.
      if (isLatest()) throw e;
      return SUPERSEDED;
    }
  }, [refused, latest]);

  useEffect(() => {
    load().catch(loadFailure);
  }, [load, loadFailure]);

  // The payroll entry is dated `payDate` (used as entry_date by fin_post_payroll_run) and GL views aggregate
  // by entry_date, so it must post to the period that CONTAINS payDate — not periods[0] (the most-recent open
  // period). See periodSelection.ts + the finance audit H1 note. Aligns the period to the already-coded
  // cash-basis entry_date; it does NOT decide accrual-vs-cash. Undefined when no open period contains payDate
  // → the existing "No open period" guard blocks the post rather than posting to a wrong period.
  const openPeriod = findOpenPeriodContaining(periods, payDate);

  // Live check, shown BEFORE submit. The mismatch is the useful signal, not an error to swallow.
  const g = parseMoneyInput(gross);
  const n = parseMoneyInput(net);
  const w = parseMoneyInput(wh);
  const allThree = [g, n, w].every((x) => Number.isFinite(x));
  const addsUp = allThree ? Math.abs(g - (n + w)) < 0.005 : true;

  // A run counts as this one when its pay date, gross and net pay are the ones sent.
  const sameRunAs = (sent: SentRun) => {
    const sg = parseMoneyInput(sent.gross);
    const sn = parseMoneyInput(sent.net);
    return (r: Run) => r.pay_date === sent.payDate && Math.abs(Number(r.gross) - sg) < 0.005 && Math.abs(Number(r.net_pay) - sn) < 0.005;
  };
  // Only boxes still holding what was sent are cleared: figures typed while it saved stay (sweep 2026-12-25).
  const clearSentRun = (sent: SentRun) => {
    setHeld(null);
    setGross((v) => (v === sent.gross ? "" : v));
    setNet((v) => (v === sent.net ? "" : v));
    setWh((v) => (v === sent.wh ? "" : v));
    setEtax((v) => (v === sent.etax ? "" : v));
  };
  // After no answer, and from Try again: the runs are read again. A new matching run means it was recorded (true);
  // otherwise the run is held, with "Record again anyway" when the read worked and Try again when it failed.
  async function settleRun(sent: SentRun, before: number): Promise<boolean> {
    const landed = await readAgainShows("/api/finance/payroll", (b) => ((b.runs ?? []) as Run[]).filter(sameRunAs(sent)).length > before);
    void load().catch(loadFailure);
    if (landed) {
      clearSentRun(sent);
      toast.success("Payroll run recorded", "The server was slow to answer, but the run is in the list. Post it to put it in the ledger.");
      return true;
    }
    setHeld({ sent, read: landed === false, before });
    return false;
  }

  async function record() {
    if (!allThree) return toast.error("Enter gross, net pay and withholdings.");
    if (!addsUp) {
      return toast.error(
        "These figures don't add up",
        "Gross must equal net pay + withholdings. A mismatch usually means a column was misread — we won't guess which one.",
      );
    }
    // Held with no list read: nothing is sent until Try again reads the runs (supervisor round 39, broken 2).
    if (isHeld && !held?.read) return;
    const sent: SentRun = { payDate, gross, net, wh, etax };
    const sameRun = sameRunAs(sent);
    const before = runs.filter(sameRun).length;
    const clearSent = () => clearSentRun(sent);
    const res = await sendJson("/api/finance/payroll", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "record",
        periodStart: payDate.slice(0, 8) + "01",
        periodEnd: payDate,
        payDate,
        gross: g,
        netPay: n,
        withholdings: w,
        employerTax: Number.isFinite(parseMoneyInput(etax)) ? parseMoneyInput(etax) : 0,
      }),
    });
    const j = res.j;
    if (res.unknown) {
      if (await settleRun(sent, before)) return;
      return toast.error(UNSURE_TITLE, j.error ?? "The server did not answer, so this run may have been recorded.");
    }
    if (!res.ok) return toast.error(j.error ?? "Could not record the run.");
    clearSent();
    toast.success("Payroll run recorded", "Post it to put it in the ledger.");
    void load().catch(loadFailure);
  }

  async function post(id: string) {
    if (!openPeriod) return toast.error("No open period for this pay date", "Payroll posts to the ledger dated on the pay date, so that date must fall in an open period. Open or create the matching period in Finance → Periods (or adjust the pay date), then try again.");
    setBusy(id);
    try {
      const res = await sendJson("/api/finance/payroll", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "post", runId: id, periodId: openPeriod.id }),
      });
      const j = res.j;
      // The database's message names the three figures if they don't reconcile — exactly what an
      // accountant needs. Don't replace it with something generic.
      if (!res.ok) { if (res.unknown) void load().catch(loadFailure); return toast.error(j.error ?? "Could not post payroll."); }
      toast.success("Payroll posted", "Salary + employer cost expensed; net pay and taxes now show as owed.");
      void load().catch(loadFailure);
    } finally {
      setBusy(null);
    }
  }

  if (loadFailed) return <FinanceLoadFailed feature="Payroll" reason={loadError} />;

  const totalCost = runs.reduce(
    (s, r) => s + Number(r.gross || 0) + Number(r.employer_tax || 0) + Number(r.benefits || 0),
    0,
  );
  const totalGross = runs.reduce((s, r) => s + Number(r.gross || 0), 0);
  const employerCost = totalCost - totalGross;

  return (
    <>
      <TopBar title="Payroll" />
      <FinanceNav />
      <main className="mx-auto max-w-6xl px-4 py-6 space-y-6">
        {loadError && (
          <LoadFailedLine onRetry={() => load().catch(loadFailure)} className="rounded-lg border border-red-300 bg-red-50 p-4 text-sm text-red-800">
            Could not load payroll{loadErrorSuffix(loadError, "payroll")}.
          </LoadFailedLine>
        )}

        {/* Figures and empty states wait for the first load that succeeds: before it, a $0.00 total or an empty list would
            claim there is nothing (supervisor review 2026-12-24). A later refresh that fails or is refused keeps what was last
            loaded under the banner, which says it may be out of date (useLoadFailure, useRefusedLoad); only a FIRST load
            that fails shows the full could-not-load panel. */}
        {loaded ? (
        <>

        <div className="rounded-lg border border-neutral-200 p-4">
          <div className="text-xs uppercase tracking-wide text-neutral-500">
            What employing people actually cost
          </div>
          <div className="mt-1 text-3xl font-bold tabular-nums">{formatMoney(totalCost)}</div>
          <p className="mt-1 text-sm text-neutral-600">
            {formatMoney(totalGross)} in salaries plus {formatMoney(employerCost)} in employer taxes and
            benefits. <strong>Gross is not cost</strong> — the employer&apos;s share sits on top of it, and
            it&apos;s the total that belongs in a hiring decision or a project quote.
          </p>
        </div>

        <section className="rounded-lg border border-neutral-200 p-4">
          <div className="mb-2 text-sm font-medium">Record a run from your provider</div>
          <p className="mb-3 text-xs text-neutral-500">
            We don&apos;t calculate payroll — your provider does. Enter what they computed and we&apos;ll put
            it in the books correctly.
          </p>
          <div className="flex flex-wrap items-end gap-2">
            <label className="text-xs text-neutral-600">
              Pay date
              <input type="date" value={payDate} onChange={(e) => setPayDate(e.target.value)}
                className="mt-1 block rounded-md border border-neutral-300 px-2 py-1.5 text-sm" />
            </label>
            <label className="text-xs text-neutral-600">
              Gross
              <input value={gross} onChange={(e) => setGross(e.target.value)} inputMode="decimal" placeholder="10000.00"
                className="mt-1 block w-28 rounded-md border border-neutral-300 px-2 py-1.5 text-sm" />
            </label>
            <label className="text-xs text-neutral-600">
              Net pay
              <input value={net} onChange={(e) => setNet(e.target.value)} inputMode="decimal" placeholder="7500.00"
                className="mt-1 block w-28 rounded-md border border-neutral-300 px-2 py-1.5 text-sm" />
            </label>
            <label className="text-xs text-neutral-600">
              Withholdings
              <input value={wh} onChange={(e) => setWh(e.target.value)} inputMode="decimal" placeholder="2500.00"
                className="mt-1 block w-28 rounded-md border border-neutral-300 px-2 py-1.5 text-sm" />
            </label>
            <label className="text-xs text-neutral-600">
              Employer tax
              <input value={etax} onChange={(e) => setEtax(e.target.value)} inputMode="decimal" placeholder="1500.00"
                className="mt-1 block w-28 rounded-md border border-neutral-300 px-2 py-1.5 text-sm" />
            </label>
            <button onClick={() => void latch.run(record)} disabled={latch.busy || (isHeld && !held?.read)}
              className="inline-flex items-center gap-1 rounded-md bg-neutral-900 px-3 py-1.5 text-sm text-white disabled:opacity-50">
              <Plus size={14} /> {isHeld && held?.read ? "Record again anyway" : "Record"}
            </button>
          </div>
          {isHeld && held && (held.read ? (
            <p role="status" className="mt-2 text-xs text-amber-700">
              The server did not answer, and this run is not in the runs read just now, so it was probably not recorded: pressing Record again anyway sends it once more.
            </p>
          ) : (
            <LoadFailedLine onRetry={() => settleRun(held.sent, held.before)} className="mt-2 text-xs text-amber-700">
              The server did not answer, so this run may have been recorded, and the runs could not be read again. Check in a moment: recording it again would file it twice if the first one went.
            </LoadFailedLine>
          ))}

          {/* The mismatch is surfaced BEFORE submit, and we say what it means rather than silently
              fixing it. A derived figure would post a balanced, wrong entry that nothing would catch. */}
          {allThree && !addsUp && (
            <div className="mt-3 rounded-md border border-amber-300 bg-amber-50 p-2.5 text-xs text-amber-900">
              These don&apos;t add up: gross {formatMoney(g)} ≠ net {formatMoney(n)} + withholdings{" "}
              {formatMoney(w)} ({formatMoney(n + w)}). That usually means a column was misread on import.
              We won&apos;t guess which one — check the figures against your provider.
            </div>
          )}
        </section>

        <section className="overflow-x-auto rounded-lg border border-neutral-200">
          <table className="w-full text-sm">
            <thead className="bg-neutral-50 text-left text-neutral-600">
              <tr>
                <th className="px-3 py-2">Pay date</th>
                <th className="px-3 py-2 text-right">Gross</th>
                <th className="px-3 py-2 text-right">Employer cost</th>
                <th className="px-3 py-2 text-right">Total cost</th>
                <th className="px-3 py-2">Status</th>
                <th className="px-3 py-2"></th>
              </tr>
            </thead>
            <tbody>
              {runs.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-3 py-10 text-center text-sm text-neutral-500">
                    <Users className="mx-auto mb-2 text-neutral-400" size={20} />
                    No payroll recorded yet.
                  </td>
                </tr>
              )}
              {runs.map((r) => {
                const emp = Number(r.employer_tax || 0) + Number(r.benefits || 0);
                return (
                  <tr key={r.id} className="border-t border-neutral-100">
                    <td className="px-3 py-2">{r.pay_date}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{formatMoney(r.gross)}</td>
                    <td className="px-3 py-2 text-right tabular-nums text-neutral-600">{formatMoney(emp)}</td>
                    <td className="px-3 py-2 text-right font-medium tabular-nums">
                      {formatMoney(Number(r.gross) + emp)}
                    </td>
                    <td className="px-3 py-2">
                      <span
                        className={`rounded-full px-2 py-0.5 text-xs ${
                          r.status === "posted"
                            ? "bg-emerald-100 text-emerald-800"
                            : "bg-amber-100 text-amber-900"
                        }`}
                      >
                        {r.status}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-right">
                      {r.status === "draft" && (
                        <button
                          onClick={() => post(r.id)}
                          disabled={busy === r.id || !openPeriod}
                          className="rounded-md bg-neutral-900 px-2.5 py-1 text-xs text-white disabled:opacity-40"
                        >
                          {busy === r.id ? "…" : "Post to ledger"}
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
        </>
        ) : (
          !loadError && <p className="text-sm text-neutral-500" role="status">Loading payroll…</p>
        )}
      </main>
    </>
  );
}
