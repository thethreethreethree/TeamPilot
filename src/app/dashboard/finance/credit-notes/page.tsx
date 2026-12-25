"use client";

import { useEffect, useState, useCallback, useRef } from "react";
import TopBar from "@/components/layout/TopBar";
import FinanceNav from "@/components/finance/FinanceNav";
import FinanceNotSetUp from "@/components/finance/FinanceNotSetUp";
import { formatMoney, parseMoneyInput } from "@/lib/finance/format";
import { useToast } from "@/components/ui/toast";
import { Plus, CheckCircle2 } from "lucide-react";
import { accountsFrom } from "@/lib/finance/accountsFrom";
import FinanceLoadFailed from "@/components/finance/FinanceLoadFailed";
import { getJson } from "@/lib/finance/getJson";
import { sendJson, UNSURE_TITLE, readAgainShows } from "@/lib/http/fetchJson";
import { useLoadFailure } from "@/lib/finance/useLoadFailure";
import FinanceStaleNotice from "@/components/finance/FinanceStaleNotice";
import LoadFailedLine from "@/components/ui/LoadFailedLine";
import { useLatestOnly, SUPERSEDED } from "@/lib/hooks/useLatestOnly";

type Customer = { id: string; name: string };
type Invoice = { id: string; invoice_number: string; customer_id: string; status: string };
type CreditNote = {
  id: string;
  credit_number: string;
  credit_date: string;
  invoice_id: string;
  status: string;
  reason: string | null;
  total?: number;
};

const money = formatMoney;

export default function CreditNotesPage() {
  const toast = useToast();
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [notes, setNotes] = useState<CreditNote[]>([]);
  const [accountsCount, setAccountsCount] = useState<number | null>(null);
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
      const [cu, inv, cn, ac] = await Promise.all([
        getJson("/api/finance/ar/customers"),
        getJson("/api/finance/ar/invoices"),
        getJson("/api/finance/ar/credit-notes"),
        getJson("/api/finance/accounts"),
      ]);
      if (!isLatest()) return SUPERSEDED;
      setCustomers(cu.customers ?? []);
      setInvoices(inv.invoices ?? []);
      setNotes(cn.creditNotes ?? []);
      setAccountsCount(accountsFrom(ac).length);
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

  // Only issued invoices ("sent") have a receivable to credit against.
  const creditableInvoices = invoices.filter((i) => i.status === "sent");
  const invLabel = (id: string) => invoices.find((i) => i.id === id)?.invoice_number ?? id.slice(0, 8);

  const [cCust, setCCust] = useState("");
  const [cInv, setCInv] = useState("");
  const [cNum, setCNum] = useState("");
  const [cDate, setCDate] = useState("");
  const [cReason, setCReason] = useState("");
  const [cAmount, setCAmount] = useState("");
  // A credit note whose create got no answer and is not in the list read again: while the boxes hold what was sent,
  // Create turns into "Create again anyway" when the list was read and does not show it, and waits with Try again when it
  // could not be read (supervisor round 39, broken 2). A ref latch stops a double click before the re-render. `read`:
  // whether that read worked; `before`: matching notes before the press.
  type SentNote = { cust: string; inv: string; num: string; date: string; amount: string; reason: string };
  const [held, setHeld] = useState<{ sent: SentNote; read: boolean; before: number } | null>(null);
  const isHeld =
    held !== null &&
    held.sent.cust === cCust &&
    held.sent.inv === cInv &&
    held.sent.num === cNum &&
    held.sent.date === cDate &&
    held.sent.amount === cAmount &&
    held.sent.reason === cReason;
  const creatingRef = useRef(false);
  const create = async () => {
    if (!cCust || !cInv || !cNum || !cDate || !cAmount) {
      toast.error("Fill customer, invoice, number, date, and amount");
      return;
    }
    if ((isHeld && !held?.read) || creatingRef.current) return;
    creatingRef.current = true;
    try {
      await createSent({ cust: cCust, inv: cInv, num: cNum, date: cDate, amount: cAmount, reason: cReason });
    } finally {
      creatingRef.current = false;
    }
  };
  // A note counts as this one when its number and invoice are the ones sent.
  const sameNoteAs = (sent: SentNote) => (n: CreditNote) => n.credit_number === sent.num && n.invoice_id === sent.inv;
  // Only boxes still holding what was sent are cleared: words typed while it saved stay (sweep 2026-12-25).
  const clearSentNote = (sent: SentNote) => {
    setHeld(null);
    setCNum((v) => (v === sent.num ? "" : v));
    setCAmount((v) => (v === sent.amount ? "" : v));
    setCReason((v) => (v === sent.reason ? "" : v));
  };
  // After no answer, and from Try again: a new matching note in the list read again means it was created.
  const settleNote = async (sent: SentNote, before: number): Promise<boolean> => {
    const landed = await readAgainShows("/api/finance/ar/credit-notes", (b) => ((b.creditNotes ?? []) as CreditNote[]).filter(sameNoteAs(sent)).length > before);
    void load();
    if (landed) {
      clearSentNote(sent);
      toast.success("Draft credit note created", "The server was slow to answer, but the credit note is in the list.");
      return true;
    }
    setHeld({ sent, read: landed === false, before });
    return false;
  };
  const createSent = async (sent: SentNote) => {
    const before = notes.filter(sameNoteAs(sent)).length;
    const clearSent = () => clearSentNote(sent);
    setBusy(true);
    const res = await sendJson("/api/finance/ar/credit-notes", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        customerId: sent.cust,
        invoiceId: sent.inv,
        creditNumber: sent.num,
        creditDate: sent.date,
        reason: sent.reason || undefined,
        lines: [{ amount: parseMoneyInput(sent.amount), description: sent.reason || undefined }],
      }),
    });
    const j = res.j;
    setBusy(false);
    if (res.ok) {
      clearSent();
      toast.success("Draft credit note created");
      void load();
    } else if (res.unknown) {
      if (!(await settleNote(sent, before))) toast.error(UNSURE_TITLE, j?.error ?? "");
    } else toast.error("Couldn't create credit note", j?.error ?? "");
  };

  const issue = async (id: string) => {
    setBusy(true);
    const res = await sendJson(`/api/finance/ar/credit-notes/${id}/issue`, { method: "POST" });
    const j = res.j;
    setBusy(false);
    if (res.ok) {
      toast.success("Credit note issued & posted", "Dr Sales Returns / Cr Accounts Receivable");
      void load();
    } else { if (res.unknown) void load(); toast.error(res.unknown ? UNSURE_TITLE : "Couldn't issue", j?.error ?? ""); }
  };

  if (loadFailed) return <FinanceLoadFailed feature="Credit Notes" reason={staleNote} />;

  if (loaded && accountsCount === 0)
    return (
      <div className="min-h-screen bg-base">
        <TopBar title="Credit Notes" subtitle="Reduce an issued invoice — returns, over-billing, allowances" />
        <FinanceNav />
        <FinanceNotSetUp feature="Credit Notes" />
      </div>
    );

  // Until the first answer the page says it is loading: drawn early, its empty lists and zero totals would claim there
  // is nothing here for the moment before the data lands (finance review 2026-12-24).
  if (!loaded)
    return (
      <div className="min-h-screen bg-base">
        <TopBar title="Credit Notes" subtitle="Reduce an issued invoice — returns, over-billing, allowances" />
        <FinanceNav />
        <p role="status" className="p-4 md:p-6 max-w-5xl mx-auto text-xs text-muted">Loading Credit Notes…</p>
      </div>
    );

  return (
    <div className="min-h-screen bg-base">
      <TopBar title="Credit Notes" subtitle="Reduce an issued invoice — returns, over-billing, allowances" />
      <FinanceNav />
      <FinanceStaleNotice reason={staleNote} onRetry={() => load()} />
      <div className="p-4 md:p-6 space-y-6 max-w-5xl mx-auto">
        <p className="text-xs text-muted">
          A credit note reduces what a customer owes on an <strong>issued</strong> invoice. Issuing it
          posts a real entry (Dr Sales Returns &amp; Allowances 4900 / Cr Accounts Receivable) and
          lowers the invoice&apos;s outstanding in Receivables + aging. Contra-revenue treatment keeps
          gross revenue visible. A credit can&apos;t exceed the invoice&apos;s outstanding, and (SoD)
          the person who created it can&apos;t issue it.
        </p>

        {/* New credit note */}
        <section className="glass-card p-5">
          <h2 className="text-sm font-semibold text-primary mb-3">New credit note</h2>
          <div className="grid grid-cols-2 md:grid-cols-3 gap-2">
            <select aria-label="Customer" value={cCust} onChange={(e) => setCCust(e.target.value)} className="bg-surface rounded-lg px-2 py-2 text-sm text-primary border border-default">
              <option value="">Customer…</option>
              {customers.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
            <select aria-label="Invoice" value={cInv} onChange={(e) => setCInv(e.target.value)} className="bg-surface rounded-lg px-2 py-2 text-sm text-primary border border-default">
              <option value="">Invoice…</option>
              {creditableInvoices
                .filter((i) => !cCust || i.customer_id === cCust)
                .map((i) => (
                  <option key={i.id} value={i.id}>{i.invoice_number}</option>
                ))}
            </select>
            <input aria-label="Credit #" value={cNum} onChange={(e) => setCNum(e.target.value)} placeholder="Credit #" className="bg-surface rounded-lg px-2 py-2 text-sm text-primary border border-default" />
            <input aria-label="Credit note date" type="date" value={cDate} onChange={(e) => setCDate(e.target.value)} className="bg-surface rounded-lg px-2 py-2 text-sm text-primary border border-default" />
            <input aria-label="Amount" value={cAmount} onChange={(e) => setCAmount(e.target.value)} inputMode="decimal" placeholder="Amount" className="bg-surface rounded-lg px-2 py-2 text-sm text-primary border border-default" />
            <input aria-label="Reason" value={cReason} onChange={(e) => setCReason(e.target.value)} placeholder="Reason (optional)" className="bg-surface rounded-lg px-2 py-2 text-sm text-primary border border-default" />
          </div>
          <button onClick={create} disabled={busy || (isHeld && !held?.read)} className="mt-3 inline-flex items-center gap-1 px-3 py-2 rounded-lg bg-brand text-black text-sm font-medium disabled:opacity-60">
            <Plus className="w-4 h-4" /> {isHeld && held?.read ? "Create again anyway" : "Create draft credit note"}
          </button>
          {isHeld && held && (held.read ? (
            <p role="status" className="text-[11px] text-amber-300 mt-2">
              The server did not answer, and this credit note is not in the list read just now, so it was probably not created: pressing Create again anyway sends it once more.
            </p>
          ) : (
            <LoadFailedLine onRetry={() => settleNote(held.sent, held.before)} className="text-[11px] text-amber-300 mt-2">
              The server did not answer, so this credit note may have been created, and the list could not be read again. Check in a moment before creating it again.
            </LoadFailedLine>
          ))}
          {creditableInvoices.length === 0 && (
            <p className="text-[11px] text-muted mt-2">No issued invoices yet — a credit note applies to an invoice that&apos;s been issued (sent).</p>
          )}
        </section>

        {/* Credit notes list */}
        <section className="glass-card p-5">
          <h2 className="text-sm font-semibold text-primary mb-3">Credit notes</h2>
          {notes.length === 0 ? (
            <p className="text-xs text-muted">No credit notes yet.</p>
          ) : (
            <div className="overflow-x-auto"><table className="w-full text-sm">
              <thead>
                <tr className="border-b border-default text-muted text-xs uppercase tracking-wider">
                  <th className="text-left pb-2 pr-3">Credit #</th>
                  <th className="text-left pb-2 pr-3">Date</th>
                  <th className="text-left pb-2 pr-3">Invoice</th>
                  <th className="text-right pb-2 pr-3">Amount</th>
                  <th className="text-left pb-2 pr-3">Status</th>
                  <th className="text-right pb-2">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-default">
                {notes.map((n) => (
                  <tr key={n.id}>
                    <td className="py-2 pr-3 text-primary">{n.credit_number}</td>
                    <td className="py-2 pr-3 font-mono text-muted text-xs">{n.credit_date}</td>
                    <td className="py-2 pr-3 text-secondary">{invLabel(n.invoice_id)}</td>
                    <td className="py-2 pr-3 text-right font-mono text-secondary">{money(n.total ?? 0)}</td>
                    <td className="py-2 pr-3">
                      <span className="text-xs px-2 py-0.5 rounded-full bg-surface-raised text-secondary">{n.status}</span>
                    </td>
                    <td className="py-2 text-right">
                      {n.status === "draft" && (
                        <button onClick={() => issue(n.id)} disabled={busy} className="inline-flex items-center gap-1 text-xs px-2 py-1 rounded bg-emerald-500/15 text-emerald-300 disabled:opacity-60">
                          <CheckCircle2 className="w-3 h-3" /> Issue
                        </button>
                      )}
                      {n.status === "issued" && <span className="text-xs text-emerald-400">Issued</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table></div>
          )}
        </section>
      </div>
    </div>
  );
}
