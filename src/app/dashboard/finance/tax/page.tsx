"use client";

import { useEffect, useState, useCallback, useRef } from "react";
import TopBar from "@/components/layout/TopBar";
import FinanceNav from "@/components/finance/FinanceNav";
import FinanceNotSetUp from "@/components/finance/FinanceNotSetUp";
import { formatMoney } from "@/lib/finance/format";
import { useToast } from "@/components/ui/toast";
import { Plus, Lock } from "lucide-react";
import { accountsFrom } from "@/lib/finance/accountsFrom";
import FinanceLoadFailed from "@/components/finance/FinanceLoadFailed";
import { getJson, ServerSaid } from "@/lib/finance/getJson";
import { sendJson, UNSURE_TITLE } from "@/lib/http/fetchJson";
import { useConfirmDialog } from "@/components/ui/usePromptDialog";
import { useLoadFailure } from "@/lib/finance/useLoadFailure";
import FinanceStaleNotice from "@/components/finance/FinanceStaleNotice";
import { useLatestOnly, SUPERSEDED } from "@/lib/hooks/useLatestOnly";
import LoadFailedLine from "@/components/ui/LoadFailedLine";
import { loadErrorSuffix } from "@/lib/finance/loadErrorText";

type TaxCode = { id: string; code: string; name: string; jurisdiction: string | null; rate_pct: number; kind: string; direction: string; is_active: boolean };
type TaxReport = { rows: { jurisdiction: string; output_tax: number; input_tax: number; net_tax: number }[]; total_output: number; total_input: number; total_net: number };
const money = formatMoney;

export default function TaxPage() {
  const toast = useToast();
  const [accountsCount, setAccountsCount] = useState<number | null>(null);
  const [codes, setCodes] = useState<TaxCode[]>([]);
  const [report, setReport] = useState<TaxReport | null>(null);
  const [reportFailed, setReportFailed] = useState(false);
  // The route's own sentence for a refused read, said after ours (cross-exam round 5, as Statements does). A network
  // failure or a bare status carries no sentence, so nothing is added for those.
  const [reportReason, setReportReason] = useState<string | null>(null);
  // The report has its own read, apart from the page's first load. Until it answers for the range on screen the panel
  // says it is loading: "No tax in this period" before the answer, or the last range's figures under the new dates,
  // would each claim something nobody had read yet (supervisor 2026-12-24).
  const [reportLoading, setReportLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  // A failed load is "couldn't load", not "not set up" (2026-11-23; see accountsFrom / FinanceLoadFailed).
  const [loadFailed, setLoadFailed] = useState(false);
  // A load that fails after the first keeps the page and says so in a lasting notice (useLoadFailure).
  const [staleNote, setStaleNote] = useState<string | null>(null);
  const loadFailure = useLoadFailure(loaded, setStaleNote, setLoadFailed);

  const year = new Date().getFullYear();
  const [from, setFrom] = useState(`${year}-01-01`);
  const [to, setTo] = useState(`${year}-12-31`);

  // Only the newest load counts (supervisor 2026-12-24): a Try again that lands after a newer refresh neither sets
  // its older data nor clears the notice over data that may be out of date.
  const latest = useLatestOnly();
  const load = useCallback(async () => {
    const isLatest = latest();
    try {
      setLoadFailed(false);
      const [ac, tc] = await Promise.all([
        getJson("/api/finance/accounts"),
        getJson("/api/finance/tax-codes"),
      ]);
      if (!isLatest()) return SUPERSEDED;
      setAccountsCount(accountsFrom(ac).length);
      setCodes(tc.taxCodes ?? []);
      setStaleNote(null);
    } catch (e) {
      if (!isLatest()) return SUPERSEDED;
      loadFailure(e);
    } finally {
      if (isLatest()) setLoaded(true);
    }
  }, [loadFailure, latest]);
  useEffect(() => { void load(); }, [load]);

  // Each date edit starts a read; only the newest may land, or a slower answer for the old range sits under the new one.
  const reportSeq = useRef(0);
  // A range that ends before it starts holds no day: say so rather than read it and show "No tax in this period".
  const reversed = Boolean(from && to && to < from);
  const loadReport = useCallback(async () => {
    const seq = ++reportSeq.current;
    if (to && from && to < from) {
      setReport(null);
      setReportFailed(false);
      setReportLoading(false);
      return;
    }
    setReportLoading(true);
    setReportFailed(false);
    const qs = new URLSearchParams();
    if (from) qs.set("from", from);
    if (to) qs.set("to", to);
    // A failed read is said, never drawn as "no tax activity" (review 2026-12-14).
    try {
      const r = await getJson(`/api/finance/tax-report?${qs.toString()}`);
      if (seq !== reportSeq.current) return;
      setReport(r.report ?? null);
      setReportFailed(false);
      setReportReason(null);
      setReportLoading(false);
    } catch (e) {
      if (seq !== reportSeq.current) return;
      setReport(null);
      setReportFailed(true);
      // getJson marks the route's own sentence; only that is shown (CLAUDE.md §2.2: the verdict, not a re-derivation).
      setReportReason(e instanceof ServerSaid ? e.message : null);
      setReportLoading(false);
    }
  }, [from, to]);
  useEffect(() => { void loadReport(); }, [loadReport]);

  const [cCode, setCCode] = useState("");
  const [cName, setCName] = useState("");
  const [cJur, setCJur] = useState("");
  const [cRate, setCRate] = useState("");
  const [cDir, setCDir] = useState<"output" | "input">("output");
  const createCode = async () => {
    if (!cCode || !cName || !cRate) { toast.error("Fill code, name, and rate"); return; }
    const sent = { code: cCode, name: cName, jur: cJur, rate: cRate };
    setBusy(true);
    const res = await sendJson("/api/finance/tax-codes", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code: sent.code, name: sent.name, jurisdiction: sent.jur || undefined, ratePct: Number(sent.rate), direction: cDir }),
    });
    const j = res.j;
    setBusy(false);
    if (res.ok) {
      // Only boxes still holding what was sent are cleared: words typed while it saved stay (sweep 2026-12-25).
      setCCode((v) => (v === sent.code ? "" : v));
      setCName((v) => (v === sent.name ? "" : v));
      setCJur((v) => (v === sent.jur ? "" : v));
      setCRate((v) => (v === sent.rate ? "" : v));
      toast.success("Tax code created");
      void load();
    }
    else { if (res.unknown) void load(); toast.error(res.unknown ? UNSURE_TITLE : "Couldn't create tax code", j?.error ?? ""); }
  };

  const [closeYear, setCloseYear] = useState(String(year));
  // The app's own dialog, not window.confirm (review 2026-12-17). It names the window being closed: fin_close_year
  // closes the CALENDAR year (January 1 to December 31) — there is no fiscal-year start setting — so a company on a
  // July-June year must not read "fiscal year 2026" as its own year (close-year route, known limitation).
  const [confirm, confirmDialog] = useConfirmDialog();
  const doClose = async (action: "close" | "reopen") => {
    const ok = await confirm(
      action === "close"
        ? {
            title: `Close ${closeYear} (January 1 to December 31, ${closeYear})?`,
            description: "This posts the closing entries to Retained Earnings and locks every period in that calendar year.",
            confirmLabel: "Close year",
          }
        : {
            title: `Reopen ${closeYear}?`,
            description: "This reverses the closing entry and unlocks the year's periods.",
            confirmLabel: "Reopen",
          },
    );
    if (!ok) return;
    setBusy(true);
    const res = await sendJson("/api/finance/close-year", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ fiscalYear: Number(closeYear), action }),
    });
    const j = res.j;
    setBusy(false);
    if (res.ok) toast.success(action === "close" ? `Year ${closeYear} closed` : `Year ${closeYear} reopened`, "Retained Earnings updated; periods locked/unlocked.");
    else { if (res.unknown) void load(); toast.error(res.unknown ? UNSURE_TITLE : `Couldn't ${action} the year`, j?.error ?? ""); }
  };

  if (loadFailed) return <FinanceLoadFailed feature="Tax" reason={staleNote} />;

  if (loaded && accountsCount === 0)
    return (
      <div className="min-h-screen bg-base">
        <TopBar title="Tax & Compliance" subtitle="Tax codes, liability report, year-end close" />
        <FinanceNav />
        <FinanceNotSetUp feature="Tax" />
      </div>
    );

  // Until the first answer the page says it is loading: drawn early, its empty lists and zero totals would claim there
  // is nothing here for the moment before the data lands (finance review 2026-12-24).
  if (!loaded)
    return (
      <div className="min-h-screen bg-base">
        <TopBar title="Tax & Compliance" subtitle="Tax codes, liability report, year-end close" />
        <FinanceNav />
        <p role="status" className="p-4 md:p-6 max-w-5xl mx-auto text-xs text-muted">Loading Tax…</p>
      </div>
    );

  return (
    <div className="min-h-screen bg-base">
      <TopBar title="Tax & Compliance" subtitle="Tax codes, liability report, year-end close" />
      <FinanceNav />
      <FinanceStaleNotice reason={staleNote} onRetry={() => load()} />
      <div className="p-4 md:p-6 space-y-6 max-w-5xl mx-auto">
        {/* Tax liability / filing report */}
        <section className="glass-card p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <h2 className="text-sm font-semibold text-primary">Tax liability — output − input, by jurisdiction</h2>
            <span className="inline-flex items-center gap-1 text-xs text-muted">
              <input aria-label="From" type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="bg-surface rounded px-2 py-1 text-primary border border-default" />
              <span>→</span>
              <input aria-label="To" type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} className="bg-surface rounded px-2 py-1 text-primary border border-default" />
            </span>
          </div>
          <p className="text-xs text-muted mb-3">
            Output tax is net of the tax given back by issued credit notes, counted in the period of the credit date.
          </p>
          {reversed ? (
            <p role="alert" className="mt-3 text-sm text-amber-700 dark:text-amber-300">The To date is before the From date. Pick a To date on or after the From date.</p>
          ) : reportFailed ? (
            <LoadFailedLine onRetry={() => { void loadReport(); }} className="mt-3 text-sm text-amber-700 dark:text-amber-300">Couldn&apos;t load the tax report{loadErrorSuffix(reportReason, "the tax report")}.</LoadFailedLine>
          ) : reportLoading ? (
            <p role="status" className="text-xs text-muted">Loading the tax report…</p>
          ) : !report || report.rows.length === 0 ? (
            <p className="text-xs text-muted">No tax in this period. Output tax comes from issued invoices, input tax from approved bills.</p>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-default text-muted text-xs uppercase tracking-wider">
                  <th className="text-left pb-2 pr-3">Jurisdiction</th>
                  <th className="text-right pb-2 pr-3">Output (owed)</th>
                  <th className="text-right pb-2 pr-3">Input (reclaim)</th>
                  <th className="text-right pb-2">Net</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-default">
                {report.rows.map((r) => (
                  <tr key={r.jurisdiction}>
                    <td className="py-2 pr-3 text-secondary">{r.jurisdiction}</td>
                    <td className="py-2 pr-3 text-right font-mono text-secondary">{money(r.output_tax)}</td>
                    <td className="py-2 pr-3 text-right font-mono text-secondary">{money(r.input_tax)}</td>
                    <td className="py-2 text-right font-mono text-primary">{money(r.net_tax)}</td>
                  </tr>
                ))}
                <tr className="border-t-2 border-default font-semibold">
                  <td className="py-2 pr-3 text-primary">Total net tax {report.total_net >= 0 ? "owed" : "refundable"}</td>
                  <td className="py-2 pr-3 text-right font-mono text-primary">{money(report.total_output)}</td>
                  <td className="py-2 pr-3 text-right font-mono text-primary">{money(report.total_input)}</td>
                  <td className="py-2 text-right font-mono text-primary">{money(report.total_net)}</td>
                </tr>
              </tbody>
            </table>
          )}
        </section>

        {/* Tax codes */}
        <section className="glass-card p-5">
          <h2 className="text-sm font-semibold text-primary mb-3">Tax codes</h2>
          <div className="flex flex-wrap gap-2 mb-3">
            {codes.map((c) => (
              <span key={c.id} className="text-xs px-2 py-1 rounded-full bg-surface-raised text-secondary">
                {c.code} · {c.rate_pct}% · {c.direction === "output" ? "sales" : "purchases"}{c.jurisdiction ? ` · ${c.jurisdiction}` : ""}
              </span>
            ))}
            {codes.length === 0 && <span className="text-xs text-muted">No tax codes yet.</span>}
          </div>
          <div className="grid grid-cols-2 md:grid-cols-6 gap-2">
            <input aria-label="Code" value={cCode} onChange={(e) => setCCode(e.target.value)} placeholder="Code" className="bg-surface rounded-lg px-2 py-2 text-sm text-primary border border-default" />
            <input aria-label="Name" value={cName} onChange={(e) => setCName(e.target.value)} placeholder="Name (e.g. VAT 20%)" className="md:col-span-2 bg-surface rounded-lg px-2 py-2 text-sm text-primary border border-default" />
            <input aria-label="Jurisdiction" value={cJur} onChange={(e) => setCJur(e.target.value)} placeholder="Jurisdiction" className="bg-surface rounded-lg px-2 py-2 text-sm text-primary border border-default" />
            <input aria-label="Rate %" value={cRate} onChange={(e) => setCRate(e.target.value)} inputMode="decimal" placeholder="Rate %" className="bg-surface rounded-lg px-2 py-2 text-sm text-primary border border-default" />
            <select aria-label="Direction" value={cDir} onChange={(e) => setCDir(e.target.value as "output" | "input")} className="bg-surface rounded-lg px-2 py-2 text-sm text-primary border border-default">
              <option value="output">Sales (output)</option>
              <option value="input">Purchases (input)</option>
            </select>
          </div>
          <button onClick={createCode} disabled={busy} className="mt-3 inline-flex items-center gap-1 px-3 py-2 rounded-lg bg-brand text-black text-sm font-medium disabled:opacity-60"><Plus className="w-4 h-4" /> Add tax code</button>
        </section>

        {/* Year-end close */}
        <section className="glass-card p-5">
          <h2 className="text-sm font-semibold text-primary mb-1">Year-end close</h2>
          <p className="text-[11px] text-muted mb-3">Closing a year posts the standard closing entries (zero revenue/expense into Retained Earnings) and locks its periods. Reversible via Reopen. Controller/CFO only.</p>
          <p className="text-[11px] text-muted mb-3">Years here run January 1 to December 31. If your fiscal year starts in another month, don&apos;t close it here yet: the close would cover the wrong months.</p>
          <div className="flex items-center gap-2">
            <input aria-label="Year to close" value={closeYear} onChange={(e) => setCloseYear(e.target.value)} inputMode="numeric" className="w-24 bg-surface rounded-lg px-2 py-2 text-sm text-primary border border-default" />
            <button onClick={() => doClose("close")} disabled={busy} className="inline-flex items-center gap-1 px-3 py-2 rounded-lg bg-amber-500/15 text-amber-300 text-sm disabled:opacity-60"><Lock className="w-4 h-4" /> Close year</button>
            <button onClick={() => doClose("reopen")} disabled={busy} className="inline-flex items-center gap-1 px-3 py-2 rounded-lg bg-surface-raised text-secondary text-sm disabled:opacity-60">Reopen</button>
          </div>
          {confirmDialog}
        </section>
      </div>
    </div>
  );
}
