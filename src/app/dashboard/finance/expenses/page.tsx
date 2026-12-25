"use client";

import { useEffect, useState, useCallback } from "react";
import { useSubmitLatch } from "@/lib/hooks/useSubmitLatch";
import TopBar from "@/components/layout/TopBar";
import FinanceNav from "@/components/finance/FinanceNav";
import FinanceNotSetUp from "@/components/finance/FinanceNotSetUp";
import { formatMoney, parseMoneyInput } from "@/lib/finance/format";
import { useToast } from "@/components/ui/toast";
import { Plus, Send, CheckCircle2, DollarSign } from "lucide-react";
import { accountsFrom } from "@/lib/finance/accountsFrom";
import FinanceLoadFailed from "@/components/finance/FinanceLoadFailed";
import { getJson } from "@/lib/finance/getJson";
import { readAgainShows, sendJson, UNSURE_TITLE } from "@/lib/http/fetchJson";
import { useLoadFailure } from "@/lib/finance/useLoadFailure";
import FinanceStaleNotice from "@/components/finance/FinanceStaleNotice";
import LoadFailedLine from "@/components/ui/LoadFailedLine";
import { useCurrentUserId } from "@/lib/hooks/useCurrentUserId";
import { useLatestOnly, SUPERSEDED } from "@/lib/hooks/useLatestOnly";

type Account = { id: string; code: string; name: string; type: string };
type Report = {
  id: string;
  title: string;
  status: string;
  employee_user_id: string;
  total?: number;
};
type ExpItem = { accountId: string; category: string; amount: string; taxAmount: string; description: string; costCenterId: string; projectId: string; problemId: string };
type ProblemDim = { id: string; title: string };
type Dim = { id: string; code: string; name: string };
const money = formatMoney;

export default function ExpensesPage() {
  const toast = useToast();
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [costCenters, setCostCenters] = useState<Dim[]>([]);
  const [projects, setProjects] = useState<Dim[]>([]);
  // 0179: the problem this money was spent on. Without this picker the dimension is unreachable.
  const [problems, setProblems] = useState<ProblemDim[]>([]);
  const [loaded, setLoaded] = useState(false);
  // A failed load is "couldn't load", not "not set up" (2026-11-23; see accountsFrom / FinanceLoadFailed).
  const [loadFailed, setLoadFailed] = useState(false);
  // A load that fails after the first keeps the page and says so in a lasting notice (useLoadFailure).
  const [staleNote, setStaleNote] = useState<string | null>(null);
  const loadFailure = useLoadFailure(loaded, setStaleNote, setLoadFailed);
  const [reports, setReports] = useState<Report[]>([]);
  const [busy, setBusy] = useState(false);

  // Only the newest load counts (supervisor 2026-12-24): a Try again that lands after a newer refresh neither sets
  // its older data nor clears the notice over data that may be out of date.
  const latest = useLatestOnly();
  const load = useCallback(async () => {
    const isLatest = latest();
    try {
      setLoadFailed(false);
      const [a, r, dim] = await Promise.all([
        getJson("/api/finance/accounts"),
        getJson("/api/finance/expenses/reports"),
        getJson("/api/finance/dimensions"),
      ]);
      if (!isLatest()) return SUPERSEDED;
      setAccounts(accountsFrom(a));
      setReports(r.reports ?? []);
      setCostCenters(dim.costCenters ?? []);
      setProjects(dim.projects ?? []);
      setProblems(dim.problems ?? []);
      setStaleNote(null);
    } catch (e) {
      if (!isLatest()) return SUPERSEDED;
      loadFailure(e);
    } finally {
      if (isLatest()) setLoaded(true);
    }
  }, [loadFailure, latest]);
  useEffect(() => {
    void load();
  }, [load]);

  const expenseAccounts = accounts.filter((a) => a.type === "expense");
  const [title, setTitle] = useState("");
  const [items, setItems] = useState<ExpItem[]>([{ accountId: "", category: "", amount: "", taxAmount: "", description: "", costCenterId: "", projectId: "", problemId: "" }]);
  const setItem = (i: number, patch: Partial<ExpItem>) =>
    setItems((xs) => xs.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const addItem = () => setItems((xs) => [...xs, { accountId: "", category: "", amount: "", taxAmount: "", description: "", costCenterId: "", projectId: "", problemId: "" }]);
  const rmItem = (i: number) => setItems((xs) => (xs.length > 1 ? xs.filter((_, j) => j !== i) : xs));
  const itemsTotal = items.reduce((s, x) => s + (parseMoneyInput(x.amount) || 0) + (parseMoneyInput(x.taxAmount) || 0), 0);

  const runLatched = useSubmitLatch();

  // A report whose create got no answer and is not in the list read again: while the title and items are the ones sent
  // (items compared by what they say, so touching an item and putting it back does not release it), Create draft turns
  // into "Create again anyway" when the reports were read and do not show it, and waits with Try again when they could
  // not be read (supervisor round 39, broken 2). `reread`: whether that read worked; `before`: matching reports before.
  // `total`: what the items sent add up to. A report the read shows counts as this press only when it is new since the
  // press (its id was not listed before), a draft of mine, with this title and this total (sweep 2026-12-25: the title
  // alone took a colleague's report, or an earlier one of mine, with the same title for this one).
  type SentReport = { title: string; items: ExpItem[]; total: number };
  const [held, setHeld] = useState<(SentReport & { reread: boolean; before: ReadonlySet<string> }) | null>(null);
  const isHeld = held !== null && title === held.title && JSON.stringify(items) === JSON.stringify(held.items);
  const me = useCurrentUserId();
  const isThisReport = (sent: SentReport, before: ReadonlySet<string>) => (r: Report) =>
    !before.has(r.id) &&
    r.title === sent.title &&
    r.status === "draft" &&
    (me === null || r.employee_user_id === me) &&
    (r.total === undefined || r.total === null || Math.abs(Number(r.total) - sent.total) < 0.005);
  // Only boxes still holding what was sent are cleared: a title or items changed while it saved stay.
  const clearSentReport = (sent: SentReport) => {
    setHeld(null);
    setTitle((t) => (t === sent.title ? "" : t));
    setItems((xs) => (JSON.stringify(xs) === JSON.stringify(sent.items) ? [{ accountId: "", category: "", amount: "", taxAmount: "", description: "", costCenterId: "", projectId: "", problemId: "" }] : xs));
  };
  // After no answer, and from Try again: a new report with this title in the list read again means it was created.
  const settleReport = async (sent: SentReport, before: ReadonlySet<string>): Promise<void> => {
    const landed = await readAgainShows("/api/finance/expenses/reports", (r) => ((r.reports ?? []) as Report[]).some(isThisReport(sent, before)));
    void load();
    if (landed) { clearSentReport(sent); toast.success("Draft report created", "The server was slow to answer, but the report is in the list."); return; }
    setHeld({ ...sent, reread: landed === false, before });
  };
  const create = () => runLatched(async () => {
    if (isHeld && !held?.reread) return;
    const valid = items
      .filter((x) => x.accountId && x.amount)
      .map((x) => ({
        accountId: x.accountId,
        amount: parseMoneyInput(x.amount),
        taxAmount: parseMoneyInput(x.taxAmount) || 0,
        category: x.category || undefined,
        description: x.description || undefined,
        costCenterId: x.costCenterId || undefined,
        projectId: x.projectId || undefined,
        problemId: x.problemId || undefined,
      }));
    if (!title || valid.length === 0) {
      toast.error("Fill a title and at least one item (account + amount)");
      return;
    }
    const sent: SentReport = { title, items, total: valid.reduce((t, x) => t + x.amount + x.taxAmount, 0) };
    const before: ReadonlySet<string> = new Set(reports.map((r) => r.id));
    const clearSent = () => clearSentReport(sent);
    setBusy(true);
    const res = await sendJson("/api/finance/expenses/reports", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: sent.title, items: valid }),
    });
    const j = res.j;
    if (res.ok) {
      setBusy(false);
      clearSent();
      toast.success("Draft report created");
      void load();
      return;
    }
    if (!res.unknown) { setBusy(false); toast.error("Couldn't create report", j?.error ?? ""); return; }
    await settleReport(sent, before);
    setBusy(false);
    toast.error(UNSURE_TITLE, j?.error ?? "");
  });

  const act = (id: string, action: "submit" | "approve" | "reimburse") => runLatched(async () => {
    setBusy(true);
    const res = await sendJson(`/api/finance/expenses/reports/${id}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action }),
    });
    const j = res.j;
    setBusy(false);
    if (res.ok) {
      toast.success(
        action === "submit" ? "Submitted" : action === "approve" ? "Approved & posted" : "Reimbursed"
      );
      void load();
    } else { if (res.unknown) void load(); toast.error(res.unknown ? UNSURE_TITLE : `Couldn't ${action}`, j?.error ?? ""); }
  });

  if (loadFailed) return <FinanceLoadFailed feature="Expenses" reason={staleNote} />;

  if (loaded && accounts.length === 0)
    return (
      <div className="min-h-screen bg-base">
        <TopBar title="Expenses" subtitle="Employee expense reports & reimbursement" />
        <FinanceNav />
        <FinanceNotSetUp feature="Expenses" />
      </div>
    );

  // Until the first answer the page says it is loading: drawn early, its empty lists and zero totals would claim there
  // is nothing here for the moment before the data lands (finance review 2026-12-24).
  if (!loaded)
    return (
      <div className="min-h-screen bg-base">
        <TopBar title="Expenses" subtitle="Employee expense reports & reimbursement" />
        <FinanceNav />
        <p role="status" className="p-4 md:p-6 max-w-5xl mx-auto text-xs text-muted">Loading Expenses…</p>
      </div>
    );

  return (
    <div className="min-h-screen bg-base">
      <TopBar title="Expenses" subtitle="Employee expense reports & reimbursement" />
      <FinanceNav />
      <FinanceStaleNotice reason={staleNote} onRetry={() => load()} />
      <div className="p-4 md:p-6 space-y-6 max-w-5xl mx-auto">
        <p className="text-xs text-muted">
          Submitting a report and approving it (by a DIFFERENT finance user — you can&apos;t approve
          your own) posts Dr expense / Cr Employee Reimbursements Payable; reimbursing posts Dr that
          payable / Cr Cash. Add one line per expense (account, category, amount, tax).
        </p>

        <section className="glass-card p-5">
          <h2 className="text-sm font-semibold text-primary mb-3">New expense report</h2>
          <input aria-label="Report title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Report title (e.g. Client trip — Berlin)" className="w-full mb-3 bg-surface rounded-lg px-2 py-2 text-sm text-primary border border-default" />
          <div className="space-y-2">
            <div className="hidden md:grid grid-cols-12 gap-2 text-[10px] uppercase tracking-wider text-muted px-1">
              <span className="col-span-4">Expense account</span>
              <span className="col-span-3">Category</span>
              <span className="col-span-2">Description</span>
              <span className="col-span-1 text-right">Amount</span>
              <span className="col-span-1 text-right">Tax</span>
              <span className="col-span-1" />
            </div>
            {items.map((x, i) => (
              <div key={i} className="grid grid-cols-12 gap-2 items-center">
                <select aria-label="Expense account" value={x.accountId} onChange={(e) => setItem(i, { accountId: e.target.value })} className="col-span-12 md:col-span-4 bg-surface rounded-lg px-2 py-2 text-sm text-primary border border-default">
                  <option value="">Expense account…</option>
                  {expenseAccounts.map((a) => (<option key={a.id} value={a.id}>{a.code} {a.name}</option>))}
                </select>
                <input aria-label="Category" value={x.category} onChange={(e) => setItem(i, { category: e.target.value })} placeholder="Category" className="col-span-6 md:col-span-3 bg-surface rounded-lg px-2 py-2 text-sm text-primary border border-default" />
                <input aria-label="Note" value={x.description} onChange={(e) => setItem(i, { description: e.target.value })} placeholder="Note" className="col-span-6 md:col-span-2 bg-surface rounded-lg px-2 py-2 text-sm text-primary border border-default" />
                <input aria-label="Amount" value={x.amount} onChange={(e) => setItem(i, { amount: e.target.value })} inputMode="decimal" placeholder="Amount" className="col-span-6 md:col-span-1 bg-surface rounded-lg px-2 py-2 text-sm text-right text-primary border border-default" />
                <input aria-label="Tax" value={x.taxAmount} onChange={(e) => setItem(i, { taxAmount: e.target.value })} inputMode="decimal" placeholder="Tax" className="col-span-4 md:col-span-1 bg-surface rounded-lg px-2 py-2 text-sm text-right text-primary border border-default" />
                <button onClick={() => rmItem(i)} disabled={items.length === 1} title="Remove item" className="col-span-2 md:col-span-1 text-xs text-muted hover:text-red-400 disabled:opacity-30 py-1">✕</button>
                {(costCenters.length > 0 || projects.length > 0 || problems.length > 0) && (
                  <div className="col-span-12 flex flex-wrap gap-2 pl-1">
                    <select aria-label="Cost center" value={x.costCenterId} onChange={(e) => setItem(i, { costCenterId: e.target.value })} className="text-xs bg-surface rounded px-2 py-1 text-muted border border-default">
                      <option value="">Cost center…</option>
                      {costCenters.map((c) => (<option key={c.id} value={c.id}>{c.code} {c.name}</option>))}
                    </select>
                    <select aria-label="Project" value={x.projectId} onChange={(e) => setItem(i, { projectId: e.target.value })} className="text-xs bg-surface rounded px-2 py-1 text-muted border border-default">
                      <option value="">Project…</option>
                      {projects.map((p) => (<option key={p.id} value={p.id}>{p.code} {p.name}</option>))}
                    </select>
                    {/* 0179 — which problem was this spent on? Optional. Untagged spend is REPORTED as
                        untagged, never spread across problems to make cost-per-outcome look precise. */}
                    {problems.length > 0 && (
                      <select aria-label="Problem" value={x.problemId} onChange={(e) => setItem(i, { problemId: e.target.value })} title="Which problem was this spent on?" className="text-xs bg-surface rounded px-2 py-1 text-muted border border-default">
                        <option value="">Problem…</option>
                        {problems.map((p) => (<option key={p.id} value={p.id}>{p.title.slice(0, 48)}</option>))}
                      </select>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
          <div className="flex items-center justify-between mt-3">
            <button onClick={addItem} className="text-xs text-brand hover:underline inline-flex items-center gap-1">
              <Plus className="w-3 h-3" /> Add item
            </button>
            <span className="text-xs text-muted">Total <span className="font-mono text-secondary">{money(itemsTotal)}</span></span>
          </div>
          <button onClick={create} disabled={busy || (isHeld && !held?.reread)} className="mt-3 inline-flex items-center gap-1 px-3 py-2 rounded-lg bg-brand text-black text-sm font-medium disabled:opacity-60">
            <Plus className="w-4 h-4" /> {isHeld && held?.reread ? "Create again anyway" : "Create draft"}
          </button>
          {isHeld && held && (held.reread ? (
            <p role="status" className="mt-2 text-xs text-amber-300">
              The server did not answer, and this report is not in the reports read just now, so it was probably not created: pressing Create again anyway sends it once more.
            </p>
          ) : (
            <LoadFailedLine onRetry={() => settleReport(held, held.before)} className="mt-2 text-xs text-amber-300">
              The server did not answer, so this report may have been created, and the reports could not be read again. Check in a moment: creating it again would file it twice if the first one went.
            </LoadFailedLine>
          ))}
        </section>

        <section className="glass-card p-5">
          <h2 className="text-sm font-semibold text-primary mb-3">Reports</h2>
          {reports.length === 0 ? (
            <p className="text-xs text-muted">No reports yet.</p>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-default text-muted text-xs uppercase tracking-wider">
                  <th className="text-left pb-2 pr-3">Title</th>
                  <th className="text-right pb-2 pr-3">Amount</th>
                  <th className="text-left pb-2 pr-3">Status</th>
                  <th className="text-right pb-2">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-default">
                {reports.map((r) => (
                  <tr key={r.id}>
                    <td className="py-2 pr-3 text-primary">{r.title}</td>
                    <td className="py-2 pr-3 text-right font-mono text-secondary">{money(r.total ?? 0)}</td>
                    <td className="py-2 pr-3">
                      <span className="text-xs px-2 py-0.5 rounded-full bg-surface-raised text-secondary">{r.status}</span>
                    </td>
                    <td className="py-2 text-right space-x-1">
                      {r.status === "draft" && (
                        <button onClick={() => act(r.id, "submit")} disabled={busy} className="inline-flex items-center gap-1 text-xs px-2 py-1 rounded bg-brand/20 text-brand disabled:opacity-60">
                          <Send className="w-3 h-3" /> Submit
                        </button>
                      )}
                      {r.status === "submitted" && (
                        <button onClick={() => act(r.id, "approve")} disabled={busy} className="inline-flex items-center gap-1 text-xs px-2 py-1 rounded bg-emerald-500/15 text-emerald-300 disabled:opacity-60">
                          <CheckCircle2 className="w-3 h-3" /> Approve
                        </button>
                      )}
                      {r.status === "approved" && (
                        <button onClick={() => act(r.id, "reimburse")} disabled={busy} className="inline-flex items-center gap-1 text-xs px-2 py-1 rounded bg-brand/20 text-brand disabled:opacity-60">
                          <DollarSign className="w-3 h-3" /> Reimburse
                        </button>
                      )}
                      {r.status === "reimbursed" && <span className="text-xs text-emerald-400">Reimbursed</span>}
                      {r.status === "rejected" && <span className="text-xs text-red-400">Rejected</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      </div>
    </div>
  );
}
