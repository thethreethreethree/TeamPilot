"use client";

import { useEffect, useState, useCallback, useRef } from "react";
import { useSubmitLatch } from "@/lib/hooks/useSubmitLatch";
import TopBar from "@/components/layout/TopBar";
import FinanceNav from "@/components/finance/FinanceNav";
import FinanceNotSetUp from "@/components/finance/FinanceNotSetUp";
import { formatMoney } from "@/lib/finance/format";
import { parseCsv } from "@/lib/finance/bankCsv";
import { useToast } from "@/components/ui/toast";
import { Plus, Upload, Wand2, Landmark } from "lucide-react";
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
type BankAccount = {
  id: string;
  name: string;
  institution: string | null;
  mask: string | null;
  gl_account_id: string;
  gl_balance: number;
  unmatched_count: number;
};
type Txn = {
  id: string;
  txn_date: string;
  amount: number;
  description: string | null;
  status: string;
};
const money = formatMoney;

export default function BankingPage() {
  const toast = useToast();
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [banks, setBanks] = useState<BankAccount[]>([]);
  const [txns, setTxns] = useState<Txn[]>([]);
  const [txnLoadFailed, setTxnLoadFailed] = useState(false);
  // The route's own sentence when it refused the read; null for a bare failure (supervisor round 6).
  const [txnReason, setTxnReason] = useState<string | null>(null);
  // True from the moment a different account is picked until its lines answer, so the old account's lines are
  // never shown under the new account's name and an empty list is never read as "nothing imported yet".
  const [txnsLoading, setTxnsLoading] = useState(false);
  // Honest-truncation disclosure (§3.4): the register shows the most recent 1,000 lines; if the account has more,
  // say so rather than silently hiding older history. `total` is the exact count from the API's head-count.
  const [txnTrunc, setTxnTrunc] = useState<{ truncated: boolean; total: number | null }>({
    truncated: false,
    total: 0,
  });
  // per-unmatched-line: which account the clerk says this money was FOR (never a direction)
  const [entryAcct, setEntryAcct] = useState<Record<string, string>>({});
  const [sel, setSel] = useState<string | null>(null);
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
      const [a, b] = await Promise.all([
        getJson("/api/finance/accounts"),
        getJson("/api/finance/bank/accounts"),
      ]);
      if (!isLatest()) return SUPERSEDED;
      setAccounts(accountsFrom(a));
      setBanks(b.accounts ?? []);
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

  // The account whose lines were asked for last. A slower answer for an account the clerk already clicked away from
  // is dropped, so one account's lines never show under another's name (review 2026-12-14).
  const txnsFor = useRef<string | null>(null);
  // Two refreshes of the SAME account can overlap (a match, then another): only the newest answer counts, so an older
  // failure never puts the out-of-date notice over newer lines, and an older success never replaces them (cross-exam
  // 2026-12-24; Budgets guards its lines the same way with linesSeq).
  const txnsSeq = useRef(0);
  const loadTxns = useCallback(async (bankId: string) => {
    txnsFor.current = bankId;
    const seq = ++txnsSeq.current;
    // A failed read is not "no transactions imported yet": that empty state invites a second import of the
    // same statement. Say the lines couldn't be loaded instead.
    let reason: string | null = null;
    const r = await getJson(`/api/finance/bank/accounts/${bankId}/transactions`).catch((e: unknown) => {
      reason = e instanceof ServerSaid ? e.message : null;
      return null;
    });
    if (txnsFor.current !== bankId || seq !== txnsSeq.current) return SUPERSEDED;
    setTxnsLoading(false);
    setTxnReason(r ? null : reason);
    if (!r || !Array.isArray(r.transactions)) {
      // A refresh after an import or a match keeps the lines on screen under a lasting notice; a switch has already
      // cleared them, so there the failure is said in place of the list (cross-examination 2026-12-24).
      setTxnLoadFailed(true);
      return;
    }
    setTxnLoadFailed(false);
    setTxns(r.transactions);
    setTxnTrunc({ truncated: !!r.truncated, total: typeof r.total === "number" ? r.total : null });
  }, []);
  // The account on screen now. An import, a match or an entry finishes after the clerk may have clicked another
  // account; its refresh reads that account's lines only if it is still the one shown, or it would put them under the
  // other account's name (supervisor 2026-12-24).
  const shownBank = useRef<string | null>(null);
  const refreshTxns = useCallback((bankId: string) => {
    if (shownBank.current === bankId) void loadTxns(bankId);
  }, [loadTxns]);
  useEffect(() => {
    shownBank.current = sel;
    if (sel) {
      setTxns([]);
      setTxnLoadFailed(false);
      setTxnTrunc({ truncated: false, total: 0 });
      setTxnsLoading(true);
      void loadTxns(sel);
    } else {
      setTxnsLoading(false);
      txnsFor.current = null;
      setTxns([]);
      setTxnTrunc({ truncated: false, total: 0 });
    }
  }, [sel, loadTxns]);

  // Cash-like GL accounts to link (asset type; the 1000-range).
  const cashAccounts = accounts.filter((a) => a.type === "asset");
  // The counter-side may be any account EXCEPT the bank's own cash account — Dr Cash / Cr Cash balances
  // perfectly and means nothing, which would silently "explain" the line while leaving the books wrong.
  const selBank = banks.find((b) => b.id === sel);
  const entryAccounts = accounts.filter((a) => a.id !== selBank?.gl_account_id);

  const [nName, setNName] = useState("");
  const [nInst, setNInst] = useState("");
  const [nMask, setNMask] = useState("");
  const [nGl, setNGl] = useState("");
  const runLatched = useSubmitLatch();

  const createBank = () => runLatched(async () => {
    if (!nName || !nGl) {
      toast.error("Give the account a name and pick its cash GL account");
      return;
    }
    setBusy(true);
    const sent = { nName, nInst, nMask };
    const res = await sendJson("/api/finance/bank/accounts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: nName, institution: nInst || undefined, mask: nMask || undefined, glAccountId: nGl }),
    });
    const j = res.j;
    setBusy(false);
    if (res.ok) {
      // Only boxes still holding what was sent are cleared: words typed while it saved stay (sweep 2026-12-25).
      setNName((v) => (v === sent.nName ? "" : v));
      setNInst((v) => (v === sent.nInst ? "" : v));
      setNMask((v) => (v === sent.nMask ? "" : v));
      toast.success("Bank account added");
      void load();
    } else { if (res.unknown) void load(); toast.error(res.unknown ? UNSURE_TITLE : "Couldn't add bank account", j?.error ?? ""); }
  });

  const onFile = (bankId: string, file: File) => runLatched(async () => {
    const text = await file.text();
    const { rows, skipped } = parseCsv(text);
    if (rows.length === 0) {
      toast.error("No rows parsed", "Expected a CSV with date + amount columns (and a header row).");
      return;
    }
    if (skipped > 0) {
      // Surface parse-step data loss BEFORE importing — on a financial file, silently dropping rows
      // (a genuinely unreadable date or a non-numeric amount, e.g. "abc" or a blank amount cell) must
      // not look like a complete import. (Parenthesized/trailing-minus negatives DO parse now — see
      // parseAmount in bankCsv.ts — so a skip here means the cell truly can't be read.)
      toast.warn(`${skipped} row${skipped === 1 ? "" : "s"} couldn't be read`, "Check the date and amount on those lines (an amount can have at most 4 decimals). They were not imported.");
    }
    setBusy(true);
    const res = await sendJson(`/api/finance/bank/accounts/${bankId}/import`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ rows }),
    });
    const j = res.j;
    setBusy(false);
    if (res.ok) {
      toast.success(`Imported ${j.imported} of ${j.submitted} rows`, j.imported < j.submitted ? "Duplicates skipped." : undefined);
      const unchecked = Number(j.unchecked) || 0;
      if (unchecked > 0) {
        toast.warn(
          `${unchecked} row${unchecked === 1 ? "" : "s"} had no transaction id`,
          "They can't be checked for repeats, so importing this file again would add them twice.",
        );
      }
      void load();
      refreshTxns(bankId);
    } else { if (res.unknown) void load(); toast.error(res.unknown ? UNSURE_TITLE : "Import failed", j?.error ?? ""); }
  });

  const autoMatch = (bankId: string) => runLatched(async () => {
    setBusy(true);
    const res = await sendJson(`/api/finance/bank/accounts/${bankId}/automatch`, { method: "POST" });
    const j = res.j;
    setBusy(false);
    if (res.ok) {
      toast.success(`Auto-matched ${j.matched} transaction${j.matched === 1 ? "" : "s"}`, "Equal amount, within ±3 days, single candidate.");
      void load();
      refreshTxns(bankId);
    } else { if (res.unknown) void load(); toast.error(res.unknown ? UNSURE_TITLE : "Auto-match failed", j?.error ?? ""); }
  });

  /**
   * Create the missing ledger entry for a bank line nobody recorded (a fee, interest, an FX charge).
   *
   * Before this existed, an unexplained bank line had exactly one disposal: Ignore. And ignoring is the
   * dangerous one — the row leaves the worklist while the ledger stays wrong, so cash disagrees with the
   * bank by that amount permanently and the reconciliation reports itself finished. A worklist you can
   * empty by hiding rows is not a control.
   *
   * The clerk picks ONE account — what the money was FOR. They are never asked for a direction, and the
   * UI deliberately gives them no way to express one: the database derives Dr/Cr from the bank line's
   * sign. A reconciliation entry posted backwards still BALANCES, so no downstream check would ever
   * catch a fee booked as income.
   */
  const createEntry = (txnId: string, bankId: string) => runLatched(async () => {
    const accountId = entryAcct[txnId];
    if (!accountId) {
      toast.error("Pick what this was for", "Choose the account this money belongs to.");
      return;
    }
    setBusy(true);
    const res = await sendJson(`/api/finance/bank/transactions/${txnId}/create-entry`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ accountId }),
    });
    const j = res.j;
    setBusy(false);
    if (!res.ok) {
      if (res.unknown) void load();
      // The database's message names the real obstacle ("no OPEN period covers that date"). Replacing it
      // with our own wording would throw away the only fact the clerk can act on.
      toast.error(res.unknown ? UNSURE_TITLE : "Couldn't create the entry", j.error ?? undefined);
      return;
    }
    toast.success("Entry posted and matched", "The bank line is now explained by a real ledger entry.");
    setEntryAcct((m) => {
      const next = { ...m };
      delete next[txnId];
      return next;
    });
    void load();
    refreshTxns(bankId);
  });

  const ignore = (txnId: string, bankId: string) => runLatched(async () => {
    setBusy(true);
    const res = await sendJson(`/api/finance/bank/transactions/${txnId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "ignore" }),
    });
    setBusy(false);
    if (res.ok) { void load(); refreshTxns(bankId); }
    else if (res.unknown) { void load(); refreshTxns(bankId); toast.error(UNSURE_TITLE, res.j.error); }
    else toast.error("Couldn't ignore");
  });

  if (loadFailed) return <FinanceLoadFailed feature="Banking" reason={staleNote} />;

  if (loaded && accounts.length === 0)
    return (
      <div className="min-h-screen bg-base">
        <TopBar title="Banking & Reconciliation" subtitle="Bank accounts, statement import, reconcile to the ledger" />
        <FinanceNav />
        <FinanceNotSetUp feature="Banking" />
      </div>
    );

  // Until the first answer the page says it is loading: drawn early, its empty lists and zero totals would claim there
  // is nothing here for the moment before the data lands (finance review 2026-12-24).
  if (!loaded)
    return (
      <div className="min-h-screen bg-base">
        <TopBar title="Banking & Reconciliation" subtitle="Bank accounts, statement import, reconcile to the ledger" />
        <FinanceNav />
        <p role="status" className="p-4 md:p-6 max-w-5xl mx-auto text-xs text-muted">Loading Banking…</p>
      </div>
    );

  const acctLabel = (id: string) => {
    const a = accounts.find((x) => x.id === id);
    return a ? `${a.code} ${a.name}` : id.slice(0, 8);
  };

  return (
    <div className="min-h-screen bg-base">
      <TopBar title="Banking & Reconciliation" subtitle="Bank accounts, statement import, reconcile to the ledger" />
      <FinanceNav />
      <FinanceStaleNotice reason={staleNote} onRetry={() => load()} />
      <div className="p-4 md:p-6 space-y-6 max-w-5xl mx-auto">
        <p className="text-xs text-muted">
          The ledger stays the source of truth. Import a bank/card statement (CSV), then auto-match its
          lines to your posted cash entries (equal amount, within ±3 days). Anything unmatched is
          surfaced here — it means the bank and the books disagree, not that a figure is hidden.
        </p>

        {/* Bank accounts + positions */}
        <section className="glass-card p-5">
          <h2 className="text-sm font-semibold text-primary mb-3">Bank accounts</h2>
          {banks.length === 0 ? (
            <p className="text-xs text-muted mb-3">No bank accounts yet. Add one and link it to a cash GL account.</p>
          ) : (
            <div className="space-y-2 mb-4">
              {banks.map((b) => (
                <button
                  key={b.id}
                  onClick={() => setSel(sel === b.id ? null : b.id)}
                  className={`w-full text-left glass-card p-3 flex items-center justify-between hover:border-brand/40 transition-colors ${sel === b.id ? "border-brand" : ""}`}
                >
                  <span className="flex items-center gap-2">
                    <Landmark className="w-4 h-4 text-brand" />
                    <span>
                      <span className="text-sm text-primary">{b.name}</span>
                      <span className="text-[11px] text-muted ml-2">{b.institution ?? ""}{b.mask ? ` ••${b.mask}` : ""} · {acctLabel(b.gl_account_id)}</span>
                    </span>
                  </span>
                  <span className="text-right">
                    <span className="text-sm font-mono text-secondary">{money(b.gl_balance)}</span>
                    {b.unmatched_count > 0 && (
                      <span className="ml-2 text-[10px] px-1.5 py-0.5 rounded-full bg-amber-500/15 text-amber-300">{b.unmatched_count} unmatched</span>
                    )}
                  </span>
                </button>
              ))}
            </div>
          )}
          {/* Add bank account */}
          <div className="grid grid-cols-2 md:grid-cols-5 gap-2">
            <input aria-label="Account name" value={nName} onChange={(e) => setNName(e.target.value)} placeholder="Account name" className="bg-surface rounded-lg px-2 py-2 text-sm text-primary border border-default" />
            <input aria-label="Institution" value={nInst} onChange={(e) => setNInst(e.target.value)} placeholder="Institution" className="bg-surface rounded-lg px-2 py-2 text-sm text-primary border border-default" />
            <input aria-label="Last 4" value={nMask} onChange={(e) => setNMask(e.target.value)} placeholder="Last 4" className="bg-surface rounded-lg px-2 py-2 text-sm text-primary border border-default" />
            <select aria-label="Cash GL account" value={nGl} onChange={(e) => setNGl(e.target.value)} className="bg-surface rounded-lg px-2 py-2 text-sm text-primary border border-default">
              <option value="">Cash GL account…</option>
              {cashAccounts.map((a) => (<option key={a.id} value={a.id}>{a.code} {a.name}</option>))}
            </select>
            <button onClick={createBank} disabled={busy} className="inline-flex items-center justify-center gap-1 px-3 py-2 rounded-lg bg-brand text-black text-sm font-medium disabled:opacity-60">
              <Plus className="w-4 h-4" /> Add
            </button>
          </div>
        </section>

        {/* Selected account: import + reconcile */}
        {sel && (
          <section className="glass-card p-5">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-sm font-semibold text-primary">Reconcile — {banks.find((b) => b.id === sel)?.name}</h2>
              <div className="flex items-center gap-2">
                <label className="inline-flex items-center gap-1 text-xs px-3 py-1.5 rounded-lg bg-surface-raised text-secondary hover:text-primary cursor-pointer">
                  <Upload className="w-3.5 h-3.5" /> Import CSV
                  <input type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) void onFile(sel, f); e.target.value = ""; }} />
                </label>
                <button onClick={() => autoMatch(sel)} disabled={busy} className="inline-flex items-center gap-1 text-xs px-3 py-1.5 rounded-lg bg-brand/20 text-brand disabled:opacity-60">
                  <Wand2 className="w-3.5 h-3.5" /> Auto-match
                </button>
              </div>
            </div>
            {txnTrunc.truncated && (
              // text-secondary (theme-aware) not a raw accent: this honest-truncation notice MUST stay legible in
              // both themes, and text-amber-300 on the light-mode cream ground is ~1.4:1 (near-invisible). The
              // page's convention for readable informational text is the secondary token.
              <p className="text-[11px] text-secondary mb-2">
                {txnTrunc.total !== null ? (
                  <>
                    Showing the most recent {txns.length.toLocaleString()} of{" "}
                    {txnTrunc.total.toLocaleString()} transactions — older lines aren&apos;t listed here yet.
                  </>
                ) : (
                  <>
                    Showing the most recent {txns.length.toLocaleString()} transactions — there may be older
                    lines not listed here.
                  </>
                )}
              </p>
            )}
            {txnLoadFailed && txns.length > 0 && !txnsLoading && (
              <LoadFailedLine onRetry={() => loadTxns(sel)} className="mb-2 text-xs text-amber-700 dark:text-amber-300">
                {txnReason ? `${txnReason} ` : "The last refresh of these transactions did not finish. "}What is shown is from the
                last load and may be out of date.
              </LoadFailedLine>
            )}
            {txnsLoading ? (
              <p role="status" className="text-xs text-muted">Loading this account&apos;s transactions…</p>
            ) : txnLoadFailed && txns.length === 0 ? (
              <LoadFailedLine onRetry={() => { setTxnsLoading(true); void loadTxns(sel); }} className="text-xs text-red-500">
                Couldn&apos;t load this account&apos;s transactions{loadErrorSuffix(txnReason, "this account's transactions")}. Import a
                statement once they have loaded.
              </LoadFailedLine>
            ) : txns.length === 0 ? (
              <p className="text-xs text-muted">No transactions imported yet. Import a CSV statement to start.</p>
            ) : (
              <div className="overflow-x-auto"><table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-default text-muted text-xs uppercase tracking-wider">
                    <th className="text-left pb-2 pr-3">Date</th>
                    <th className="text-left pb-2 pr-3">Description</th>
                    <th className="text-right pb-2 pr-3">Amount</th>
                    <th className="text-left pb-2 pr-3">Status</th>
                    <th className="text-right pb-2">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-default">
                  {txns.map((t) => (
                    <tr key={t.id}>
                      <td className="py-2 pr-3 font-mono text-muted text-xs">{t.txn_date}</td>
                      <td className="py-2 pr-3 text-secondary">{t.description ?? "—"}</td>
                      <td className={`py-2 pr-3 text-right font-mono ${t.amount >= 0 ? "text-emerald-400" : "text-secondary"}`}>{money(t.amount)}</td>
                      <td className="py-2 pr-3">
                        <span className={`text-xs px-2 py-0.5 rounded-full ${t.status === "matched" ? "bg-emerald-500/15 text-emerald-300" : t.status === "ignored" ? "bg-surface-raised text-muted" : "bg-amber-500/15 text-amber-300"}`}>{t.status}</span>
                      </td>
                      <td className="py-2 text-right">
                        {t.status === "unmatched" && (
                          <div className="flex items-center justify-end gap-1.5">
                            {/* What was this FOR? The clerk chooses the account; the DB derives Dr/Cr from
                                the line's sign. There is deliberately no way here to pick a direction. */}
                            <select aria-label="What was this for?"
                              value={entryAcct[t.id] ?? ""}
                              onChange={(e) => setEntryAcct((m) => ({ ...m, [t.id]: e.target.value }))}
                              className="text-xs bg-surface-raised border border-default rounded-md px-1.5 py-1 max-w-[11rem]"
                            >
                              <option value="">What was this for?</option>
                              {entryAccounts.map((a) => (
                                <option key={a.id} value={a.id}>{a.code} · {a.name}</option>
                              ))}
                            </select>
                            <button
                              onClick={() => createEntry(t.id, sel)}
                              disabled={busy}
                              className="text-xs px-2 py-1 rounded-md bg-brand/20 text-brand disabled:opacity-60"
                            >
                              Create entry
                            </button>
                            <button onClick={() => ignore(t.id, sel)} disabled={busy} className="text-xs text-muted hover:text-secondary disabled:opacity-60">Ignore</button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table></div>
            )}
          </section>
        )}
      </div>
    </div>
  );
}
