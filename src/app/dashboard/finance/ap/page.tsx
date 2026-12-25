"use client";

import { useEffect, useState, useCallback, Fragment } from "react";
import { useSubmitLatch } from "@/lib/hooks/useSubmitLatch";
import TopBar from "@/components/layout/TopBar";
import FinanceNav from "@/components/finance/FinanceNav";
import FinanceNotSetUp from "@/components/finance/FinanceNotSetUp";
import { formatMoney, computeLineTax, parseMoneyInput } from "@/lib/finance/format";
import { useCompanyDayField } from "@/lib/finance/useCompanyDay";
import { useToast } from "@/components/ui/toast";
import { Plus, CheckCircle2, DollarSign, CalendarClock } from "lucide-react";
import { accountsFrom } from "@/lib/finance/accountsFrom";
import FinanceLoadFailed from "@/components/finance/FinanceLoadFailed";
import { getJson } from "@/lib/finance/getJson";
import { readAgainShows, sendJson, UNSURE_TITLE } from "@/lib/http/fetchJson";
import { useLoadFailure } from "@/lib/finance/useLoadFailure";
import FinanceStaleNotice from "@/components/finance/FinanceStaleNotice";
import LoadFailedLine from "@/components/ui/LoadFailedLine";
import { useLatestOnly, SUPERSEDED } from "@/lib/hooks/useLatestOnly";

type Vendor = { id: string; name: string };
type Account = { id: string; code: string; name: string; type: string };
type Bill = {
  id: string;
  vendor_id: string;
  bill_number: string;
  bill_date: string;
  status: string;
  total?: number;
  paid?: number;
};
type Aging = { current: number; d1_30: number; d31_60: number; d61_90: number; d90_plus: number; total: number };
type BillLine = { accountId: string; amount: string; taxAmount: string; description: string; costCenterId: string; projectId: string; taxCodeId: string; problemId: string };
type ProblemDim = { id: string; title: string };
type Dim = { id: string; code: string; name: string };
type TaxCode = { id: string; code: string; name: string; rate_pct: number; direction: string };
type Dup = { bill_id: string; vendor_name: string; bill_number: string; bill_date: string; status: string; total: number; other_bill_number: string; other_bill_date: string; other_status: string; days_apart: number };
const money = formatMoney;

export default function ApPage() {
  const toast = useToast();
  const [vendors, setVendors] = useState<Vendor[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [bills, setBills] = useState<Bill[]>([]);
  const [busy, setBusy] = useState(false);
  const [openBill, setOpenBill] = useState<string | null>(null);
  const [billLines, setBillLines] = useState<Record<string, { line_no: number; account_id: string; amount: number; tax_amount: number }[]>>({});
  const [aging, setAging] = useState<Aging | null>(null);
  const [dups, setDups] = useState<Dup[]>([]);
  const [costCenters, setCostCenters] = useState<Dim[]>([]);
  const [projects, setProjects] = useState<Dim[]>([]);
  // 0179: the problem this money was spent on. Without this picker the dimension is unreachable and
  // cost-per-outcome can never have data — a feature complete in the database and invisible in the product.
  const [problems, setProblems] = useState<ProblemDim[]>([]);
  const [taxCodes, setTaxCodes] = useState<TaxCode[]>([]);
  const [loaded, setLoaded] = useState(false);
  // A failed load is "couldn't load", not "not set up" (2026-11-23; see accountsFrom / FinanceLoadFailed).
  const [loadFailed, setLoadFailed] = useState(false);
  // A load that fails after the first keeps the page and says so in a lasting notice (useLoadFailure).
  const [staleNote, setStaleNote] = useState<string | null>(null);
  const loadFailure = useLoadFailure(loaded, setStaleNote, setLoadFailed);

  const acctName = (id: string) => {
    const a = accounts.find((x) => x.id === id);
    return a ? `${a.code} ${a.name}` : id.slice(0, 8);
  };
  const toggleBill = async (id: string) => {
    if (openBill === id) return setOpenBill(null);
    setOpenBill(id);
    if (!billLines[id]) {
      // getJson throws on a non-2xx: a failed read is said, never drawn as an empty bill (review 2026-12-14).
      try {
        const r = await getJson(`/api/finance/ap/bills/${id}`);
        setBillLines((m) => ({ ...m, [id]: r.lines ?? [] }));
      } catch {
        setOpenBill(null);
        toast.error("Couldn't load this bill", "Try again in a moment.");
      }
    }
  };

  // Only the newest load counts (supervisor 2026-12-24): a Try again that lands after a newer refresh neither sets
  // its older data nor clears the notice over data that may be out of date.
  const latest = useLatestOnly();
  const load = useCallback(async () => {
    const isLatest = latest();
    try {
      setLoadFailed(false);
      const [v, a, b, g, d, dim, tx] = await Promise.all([
        getJson("/api/finance/ap/vendors"),
        getJson("/api/finance/accounts"),
        getJson("/api/finance/ap/bills"),
        getJson("/api/finance/ap/aging"),
        getJson("/api/finance/ap/duplicates"),
        getJson("/api/finance/dimensions"),
        getJson("/api/finance/tax-codes"),
      ]);
      if (!isLatest()) return SUPERSEDED;
      setVendors(v.vendors ?? []);
      setAccounts(accountsFrom(a));
      setBills(b.bills ?? []);
      setAging(g.aging ?? null);
      setDups(d.duplicates ?? []);
      setCostCenters(dim.costCenters ?? []);
      setProjects(dim.projects ?? []);
      setProblems(dim.problems ?? []);
      setTaxCodes((tx.taxCodes ?? []).filter((t: TaxCode) => t.direction === "input"));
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

  // Synchronous double-submit latch for the money/append-only writes below (audit 2026-08-19).
  const runLatched = useSubmitLatch();

  // new vendor
  const [vName, setVName] = useState("");
  // A vendor whose add got no answer and is not in the list read again: a line says so while the box holds that name,
  // and Add stays free. fin_vendors is unique by (company_id, name) (0123), so a second press can only be refused with
  // the route's sentence, never add the vendor twice (supervisor round 39, broken 2). `reread`: whether that read worked.
  const [vNote, setVNote] = useState<{ name: string; reread: boolean } | null>(null);
  const vNoteShown = vNote !== null && vName.trim() === vNote.name;
  const addVendor = () => runLatched(async () => {
    const sent = vName.trim();
    if (!sent) return;
    const named = (list: Vendor[]) => list.filter((v) => v.name.trim() === sent).length;
    const before = named(vendors);
    // Only a box still holding the name sent is cleared: a name typed while it saved stays.
    const clearSent = () => { setVNote(null); setVName((v) => (v.trim() === sent ? "" : v)); };
    setBusy(true);
    setVNote(null);
    const res = await sendJson("/api/finance/ap/vendors", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: sent }),
    });
    const j = res.j;
    if (res.ok) {
      setBusy(false);
      clearSent();
      toast.success("Vendor added");
      void load();
      return;
    }
    if (!res.unknown) { setBusy(false); toast.error("Couldn't add vendor", j?.error ?? ""); return; }
    const landed = await readAgainShows("/api/finance/ap/vendors", (r) => named(r.vendors ?? []) > before);
    setBusy(false);
    void load();
    if (landed) { clearSent(); toast.success("Vendor added", "The server was slow to answer, but the vendor is in the list."); return; }
    setVNote({ name: sent, reread: landed === false });
    toast.error(UNSURE_TITLE, j?.error ?? "");
  });

  // new bill (single line, minimal). A bill line is normally an expense; capital purchases hit a
  // fixed-asset account. Exclude Cash / AR / Tax-Receivable (1000/1100/1200) — picking those as a
  // bill line makes a nonsensical entry. (Prevents a real user error; the API accepts any account.)
  const expenseAccounts = accounts.filter(
    (a) => a.type === "expense" || (a.type === "asset" && !["1000", "1100", "1200"].includes(a.code))
  );
  const [bVendor, setBVendor] = useState("");
  const [bNumber, setBNumber] = useState("");
  const [bDate, setBDate] = useState("");
  const [bLines, setBLines] = useState<BillLine[]>([{ accountId: "", amount: "", taxAmount: "", description: "", costCenterId: "", projectId: "", taxCodeId: "", problemId: "" }]);
  const setBLine = (i: number, patch: Partial<BillLine>) =>
    setBLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  // Applies the patch, then auto-computes tax from the selected tax code's rate (overridable after).
  const setBLineTaxed = (i: number, patch: Partial<BillLine>) =>
    setBLines((ls) => ls.map((l, j) => {
      if (j !== i) return l;
      const m = { ...l, ...patch };
      if (m.taxCodeId) {
        const rate = taxCodes.find((t) => t.id === m.taxCodeId)?.rate_pct ?? 0;
        m.taxAmount = computeLineTax(m.amount, rate);
      }
      return m;
    }));
  const addBLine = () => setBLines((ls) => [...ls, { accountId: "", amount: "", taxAmount: "", description: "", costCenterId: "", projectId: "", taxCodeId: "", problemId: "" }]);
  const rmBLine = (i: number) => setBLines((ls) => (ls.length > 1 ? ls.filter((_, j) => j !== i) : ls));
  const bTotal = bLines.reduce((s, l) => s + (parseMoneyInput(l.amount) || 0) + (parseMoneyInput(l.taxAmount) || 0), 0);
  // A bill whose create got no answer and is not in the list read again: while the vendor, number, date and lines are the
  // ones sent (lines compared by what they say, so touching a line and putting it back does not release it), Create turns
  // into "Create again anyway" when the bills were read and do not show it, and waits with Try again when they could not
  // be read (supervisor round 39, broken 2). `reread`: whether that read worked; `before`: matching bills before the press.
  type SentBill = { vendor: string; number: string; date: string; lines: BillLine[] };
  const [bHeld, setBHeld] = useState<(SentBill & { reread: boolean; before: number }) | null>(null);
  const bIsHeld =
    bHeld !== null && bVendor === bHeld.vendor && bNumber === bHeld.number && bDate === bHeld.date && JSON.stringify(bLines) === JSON.stringify(bHeld.lines);
  const sameBillAs = (sent: SentBill) => (list: Bill[]) => list.filter((b) => b.vendor_id === sent.vendor && b.bill_number === sent.number).length;
  // Only boxes still holding what was sent are cleared: a number or lines changed while it saved stay.
  const clearSentBill = (sent: SentBill) => {
    setBHeld(null);
    setBNumber((n) => (n === sent.number ? "" : n));
    setBLines((ls) => (JSON.stringify(ls) === JSON.stringify(sent.lines) ? [{ accountId: "", amount: "", taxAmount: "", description: "", costCenterId: "", projectId: "", taxCodeId: "", problemId: "" }] : ls));
  };
  // After no answer, and from Try again: a new matching bill in the list read again means it was created.
  const settleBill = async (sent: SentBill, before: number): Promise<void> => {
    const landed = await readAgainShows("/api/finance/ap/bills", (r) => sameBillAs(sent)(r.bills ?? []) > before);
    void load();
    if (landed) { clearSentBill(sent); toast.success("Draft bill created", "The server was slow to answer, but the bill is in the list."); return; }
    setBHeld({ ...sent, reread: landed === false, before });
  };
  const addBill = () => runLatched(async () => {
    if (bIsHeld && !bHeld?.reread) return;
    const validLines = bLines
      .filter((l) => l.accountId && l.amount)
      .map((l) => ({
        accountId: l.accountId,
        amount: parseMoneyInput(l.amount),
        taxAmount: parseMoneyInput(l.taxAmount) || 0,
        description: l.description || undefined,
        costCenterId: l.costCenterId || undefined,
        projectId: l.projectId || undefined,
        problemId: l.problemId || undefined,
        taxCodeId: l.taxCodeId || undefined,
      }));
    if (!bVendor || !bNumber || !bDate || validLines.length === 0) {
      toast.error("Fill vendor, number, date, and at least one line (account + amount)");
      return;
    }
    const sent: SentBill = { vendor: bVendor, number: bNumber, date: bDate, lines: bLines };
    const before = sameBillAs(sent)(bills);
    const clearSent = () => clearSentBill(sent);
    setBusy(true);
    const res = await sendJson("/api/finance/ap/bills", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ vendorId: sent.vendor, billNumber: sent.number, billDate: sent.date, lines: validLines }),
    });
    const j = res.j;
    if (res.ok) {
      setBusy(false);
      clearSent();
      toast.success("Draft bill created");
      void load();
      return;
    }
    if (!res.unknown) { setBusy(false); toast.error("Couldn't create bill", j?.error ?? ""); return; }
    await settleBill(sent, before);
    setBusy(false);
    toast.error(UNSURE_TITLE, j?.error ?? "");
  });

  const act = (billId: string, action: "approve" | "pay", amount?: number) => runLatched(async () => {
    setBusy(true);
    const url = `/api/finance/ap/bills/${billId}/${action}`;
    const res = await sendJson(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body:
        action === "pay"
          ? JSON.stringify({ amount })
          : undefined,
    });
    const j = res.j;
    setBusy(false);
    if (res.ok) {
      toast.success(action === "approve" ? "Approved & posted to the ledger" : "Paid");
      void load();
    } else { if (res.unknown) void load(); toast.error(res.unknown ? UNSURE_TITLE : `Couldn't ${action}`, j?.error ?? ""); }
  });

  // Schedule a payment for LATER, instead of paying now. Different endpoint from act() — scheduling is an
  // intent, not a posting, and it lives on the fin_payment_schedules worklist rather than the GL.
  //
  // AMD-006 Layer 3 (workflow continuity): scheduling deliberately does NOT move the bill to 'paid' or post
  // anything. If the toast just said "Scheduled" the clerk would be left wondering whether money moved. So
  // it names where the intent went (the Schedules page) and states plainly that nothing has settled yet —
  // the next action (execute it when due) happens there, and the clerk is pointed at it.
  const schedule = (billId: string, amount: number, date: string) => runLatched(async () => {
    setBusy(true);
    const res = await sendJson("/api/finance/ap/schedules", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "schedule", billId, amount, scheduledDate: date }),
    });
    const j = res.j;
    setBusy(false);
    if (res.ok) {
      // The RPC's message is the useful one when it refuses (it names how much room is actually left on the
      // bill after what's already paid + already scheduled). Don't overwrite it with generic wording.
      toast.success("Payment scheduled", "It's on the Schedules worklist. Nothing has moved yet — execute it there when it's due.");
      void load();
    } else { if (res.unknown) void load(); toast.error(res.unknown ? UNSURE_TITLE : "Couldn't schedule", j?.error ?? ""); }
  });

  return (
    <div className="min-h-screen bg-base">
      <TopBar title="Accounts Payable" subtitle="Vendors, bills, approvals & payments" />
      <FinanceNav />
      {/* Before the first load the reason belongs to the could-not-load panel below; said here too it would show twice. */}
      <FinanceStaleNotice reason={loadFailed ? null : staleNote} onRetry={() => load()} />
      {loadFailed ? (
        <FinanceLoadFailed feature="Accounts Payable" reason={staleNote} framed={false} />
      ) : loaded && accounts.length === 0 ? (
        <FinanceNotSetUp feature="Accounts Payable" />
      ) : !loaded ? (
        // Until the first answer: drawn early, its empty lists would claim there is nothing here (finance review 2026-12-24).
        <p role="status" className="p-4 md:p-6 max-w-5xl mx-auto text-xs text-muted">Loading Accounts Payable…</p>
      ) : (
      <div className="p-4 md:p-6 space-y-6 max-w-5xl mx-auto">
        <p className="text-xs text-muted">
          Functional first pass. Creating a bill and approving it posts a real double-entry journal
          entry (Dr expense / Cr Accounts Payable); paying posts Dr AP / Cr Cash. Single line + no
          tax here yet — the API supports multi-line + tax; a fuller UI is a follow-up.
        </p>

        {dups.length > 0 && (
          <section className="glass-card p-5 border-amber-500/30">
            <h2 className="text-sm font-semibold text-amber-300 mb-1">Possible duplicate bills ({dups.length})</h2>
            <p className="text-[11px] text-muted mb-3">Same vendor + same amount, within 7 days — the classic double-pay. Review before approving/paying; this is a prompt, not a verdict.</p>
            <div className="space-y-1.5">
              {dups.map((d) => (
                <div key={d.bill_id} className="flex items-center justify-between text-xs">
                  <span className="text-secondary">
                    <span className="text-primary">{d.vendor_name}</span> · {money(d.total)} —{" "}
                    <span className="font-mono">{d.bill_number}</span> ({d.bill_date}, {d.status}) vs{" "}
                    <span className="font-mono">{d.other_bill_number}</span> ({d.other_bill_date}, {d.other_status})
                  </span>
                  <span className="text-muted">{d.days_apart}d apart</span>
                </div>
              ))}
            </div>
          </section>
        )}

        {aging && aging.total > 0 && (
          <section className="glass-card p-5">
            <h2 className="text-sm font-semibold text-primary mb-3">Aging — what you owe (by due date)</h2>
            <div className="grid grid-cols-3 md:grid-cols-6 gap-2 text-center">
              {[
                { label: "Current", v: aging.current },
                { label: "1–30", v: aging.d1_30 },
                { label: "31–60", v: aging.d31_60 },
                { label: "61–90", v: aging.d61_90 },
                { label: "90+", v: aging.d90_plus, warn: true },
                { label: "Total", v: aging.total, bold: true },
              ].map((b) => (
                <div key={b.label} className="rounded-lg bg-surface-raised p-2">
                  <p className="text-[10px] text-muted uppercase tracking-wider">{b.label}</p>
                  <p className={`text-sm font-mono ${b.warn && b.v > 0 ? "text-red-400" : b.bold ? "text-primary font-semibold" : "text-secondary"}`}>{money(b.v)}</p>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Vendors */}
        <section className="glass-card p-5">
          <h2 className="text-sm font-semibold text-primary mb-3">Vendors</h2>
          <div className="flex gap-2 mb-3">
            <input aria-label="Vendor name"
              value={vName}
              onChange={(e) => setVName(e.target.value)}
              placeholder="Vendor name"
              className="flex-1 bg-surface rounded-lg px-3 py-2 text-sm text-primary border border-default"
            />
            <button
              onClick={addVendor}
              disabled={busy}
              className="inline-flex items-center gap-1 px-3 py-2 rounded-lg bg-brand text-black text-sm font-medium disabled:opacity-60"
            >
              <Plus className="w-4 h-4" /> Add
            </button>
          </div>
          {vNoteShown && (
            <p role="status" className="mb-3 text-xs text-amber-300">
              {vNote?.reread
                ? "The server did not answer, and this vendor is not in the list read just now, so it was probably not added: pressing Add sends it once more, and a name already added is refused, never added twice."
                : "The server did not answer, so this vendor may have been added, and the list could not be read again: pressing Add sends it once more, and a name already added is refused, never added twice."}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            {vendors.map((v) => (
              <span key={v.id} className="text-xs px-2 py-1 rounded-full bg-surface-raised text-secondary">
                {v.name}
              </span>
            ))}
            {vendors.length === 0 && <span className="text-xs text-muted">No vendors yet.</span>}
          </div>
        </section>

        {/* New bill — multi-line + tax (the API/RPC support it; this surfaces it). */}
        <section className="glass-card p-5">
          <h2 className="text-sm font-semibold text-primary mb-3">New bill</h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2 mb-3">
            <select aria-label="Vendor" value={bVendor} onChange={(e) => setBVendor(e.target.value)} className="bg-surface rounded-lg px-2 py-2 text-sm text-primary border border-default">
              <option value="">Vendor…</option>
              {vendors.map((v) => (
                <option key={v.id} value={v.id}>{v.name}</option>
              ))}
            </select>
            <input aria-label="Bill #" value={bNumber} onChange={(e) => setBNumber(e.target.value)} placeholder="Bill #" className="bg-surface rounded-lg px-2 py-2 text-sm text-primary border border-default" />
            <input aria-label="Bill date" type="date" value={bDate} onChange={(e) => setBDate(e.target.value)} className="bg-surface rounded-lg px-2 py-2 text-sm text-primary border border-default" />
          </div>
          <div className="space-y-2">
            <div className="hidden md:grid grid-cols-12 gap-2 text-[10px] uppercase tracking-wider text-muted px-1">
              <span className="col-span-4">Account</span>
              <span className="col-span-4">Description</span>
              <span className="col-span-2 text-right">Amount</span>
              <span className="col-span-1 text-right">Tax</span>
              <span className="col-span-1" />
            </div>
            {bLines.map((l, i) => (
              <div key={i} className="grid grid-cols-12 gap-2 items-center">
                <select aria-label="Account" value={l.accountId} onChange={(e) => setBLine(i, { accountId: e.target.value })} className="col-span-12 md:col-span-4 bg-surface rounded-lg px-2 py-2 text-sm text-primary border border-default">
                  <option value="">Account…</option>
                  {expenseAccounts.map((a) => (
                    <option key={a.id} value={a.id}>{a.code} {a.name}</option>
                  ))}
                </select>
                <input aria-label="Description" value={l.description} onChange={(e) => setBLine(i, { description: e.target.value })} placeholder="Description" className="col-span-7 md:col-span-4 bg-surface rounded-lg px-2 py-2 text-sm text-primary border border-default" />
                <input aria-label="Amount" value={l.amount} onChange={(e) => setBLineTaxed(i, { amount: e.target.value })} inputMode="decimal" placeholder="Amount" className="col-span-3 md:col-span-2 bg-surface rounded-lg px-2 py-2 text-sm text-right text-primary border border-default" />
                <input aria-label="Tax" value={l.taxAmount} onChange={(e) => setBLine(i, { taxAmount: e.target.value })} inputMode="decimal" placeholder="Tax" className="col-span-2 md:col-span-1 bg-surface rounded-lg px-2 py-2 text-sm text-right text-primary border border-default" />
                <button onClick={() => rmBLine(i)} disabled={bLines.length === 1} title="Remove line" className="col-span-12 md:col-span-1 text-xs text-muted hover:text-red-400 disabled:opacity-30 py-1">✕</button>
                {(costCenters.length > 0 || projects.length > 0 || taxCodes.length > 0 || problems.length > 0) && (
                  <div className="col-span-12 flex flex-wrap gap-2 pl-1">
                    {costCenters.length > 0 && (
                      <select aria-label="Cost center" value={l.costCenterId} onChange={(e) => setBLine(i, { costCenterId: e.target.value })} className="text-xs bg-surface rounded px-2 py-1 text-muted border border-default">
                        <option value="">Cost center…</option>
                        {costCenters.map((c) => (<option key={c.id} value={c.id}>{c.code} {c.name}</option>))}
                      </select>
                    )}
                    {projects.length > 0 && (
                      <select aria-label="Project" value={l.projectId} onChange={(e) => setBLine(i, { projectId: e.target.value })} className="text-xs bg-surface rounded px-2 py-1 text-muted border border-default">
                        <option value="">Project…</option>
                        {projects.map((p) => (<option key={p.id} value={p.id}>{p.code} {p.name}</option>))}
                      </select>
                    )}
                    {/* 0179 — WHAT PROBLEM DID THIS MONEY GO ON? The ledger cannot infer it, and inventing
                        the attribution would be a fabricated number wearing a KPI's name. So a human says
                        so, or the spend stays untagged and is REPORTED as untagged — never spread across
                        problems to make cost-per-outcome look precise. */}
                    {problems.length > 0 && (
                      <select aria-label="Problem" value={l.problemId} onChange={(e) => setBLine(i, { problemId: e.target.value })} title="Which problem was this spent on?" className="text-xs bg-surface rounded px-2 py-1 text-muted border border-default">
                        <option value="">Problem…</option>
                        {problems.map((p) => (<option key={p.id} value={p.id}>{p.title.slice(0, 48)}</option>))}
                      </select>
                    )}
                    {taxCodes.length > 0 && (
                      <select aria-label="Tax code" value={l.taxCodeId} onChange={(e) => setBLineTaxed(i, { taxCodeId: e.target.value })} className="text-xs bg-surface rounded px-2 py-1 text-muted border border-default">
                        <option value="">Tax code…</option>
                        {taxCodes.map((t) => (<option key={t.id} value={t.id}>{t.code} ({t.rate_pct}%)</option>))}
                      </select>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
          <div className="flex items-center justify-between mt-3">
            <button onClick={addBLine} className="text-xs text-brand hover:underline inline-flex items-center gap-1">
              <Plus className="w-3 h-3" /> Add line
            </button>
            <span className="text-xs text-muted">Total <span className="font-mono text-secondary">{money(bTotal)}</span></span>
          </div>
          <button onClick={addBill} disabled={busy || (bIsHeld && !bHeld?.reread)} className="mt-3 inline-flex items-center gap-1 px-3 py-2 rounded-lg bg-brand text-black text-sm font-medium disabled:opacity-60">
            <Plus className="w-4 h-4" /> {bIsHeld && bHeld?.reread ? "Create again anyway" : "Create draft bill"}
          </button>
          {bIsHeld && bHeld && (bHeld.reread ? (
            <p role="status" className="mt-2 text-xs text-amber-300">
              The server did not answer, and this bill is not in the bills read just now, so it was probably not created: pressing Create again anyway sends it once more.
            </p>
          ) : (
            <LoadFailedLine onRetry={() => settleBill(bHeld, bHeld.before)} className="mt-2 text-xs text-amber-300">
              The server did not answer, so this bill may have been created, and the bills could not be read again. Check in a moment before creating it again.
            </LoadFailedLine>
          ))}
        </section>

        {/* Bills */}
        <section className="glass-card p-5">
          <h2 className="text-sm font-semibold text-primary mb-3">Bills</h2>
          {bills.length === 0 ? (
            <p className="text-xs text-muted">No bills yet.</p>
          ) : (
            <div className="overflow-x-auto"><table className="w-full text-sm">
              <thead>
                <tr className="border-b border-default text-muted text-xs uppercase tracking-wider">
                  <th className="text-left pb-2 pr-3">Bill #</th>
                  <th className="text-left pb-2 pr-3">Date</th>
                  <th className="text-right pb-2 pr-3">Amount</th>
                  <th className="text-right pb-2 pr-3">Outstanding</th>
                  <th className="text-left pb-2 pr-3">Status</th>
                  <th className="text-right pb-2">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-default">
                {bills.map((b) => {
                  const bl = billLines[b.id];
                  return (
                  <Fragment key={b.id}>
                  <tr>
                    <td className="py-2 pr-3">
                      <button onClick={() => toggleBill(b.id)} className="text-primary hover:underline">{b.bill_number}</button>
                    </td>
                    <td className="py-2 pr-3 font-mono text-muted text-xs">{b.bill_date}</td>
                    <td className="py-2 pr-3 text-right font-mono text-secondary">{money(b.total ?? 0)}</td>
                    <td className="py-2 pr-3 text-right font-mono text-secondary">{money((b.total ?? 0) - (b.paid ?? 0))}</td>
                    <td className="py-2 pr-3">
                      <span className="text-xs px-2 py-0.5 rounded-full bg-surface-raised text-secondary">{b.status}</span>
                    </td>
                    <td className="py-2 text-right">
                      {b.status === "draft" && (
                        <button onClick={() => act(b.id, "approve")} disabled={busy} className="inline-flex items-center gap-1 text-xs px-2 py-1 rounded bg-emerald-500/15 text-emerald-300 disabled:opacity-60">
                          <CheckCircle2 className="w-3 h-3" /> Approve
                        </button>
                      )}
                      {b.status === "approved" && (
                        <div className="inline-flex flex-col items-end gap-1">
                          <PayButton
                            defaultAmount={Math.max(0, (b.total ?? 0) - (b.paid ?? 0))}
                            onPay={(amt) => act(b.id, "pay", amt)}
                            disabled={busy}
                          />
                          {/* Pay now, OR queue it for later. An approved bill is exactly what
                              fin_schedule_payment requires; before this the schedule worklist could be
                              executed and cancelled but never populated — the create step had no home. */}
                          <ScheduleButton
                            defaultAmount={Math.max(0, (b.total ?? 0) - (b.paid ?? 0))}
                            onSchedule={(amt, date) => schedule(b.id, amt, date)}
                            disabled={busy}
                          />
                        </div>
                      )}
                      {b.status === "paid" && <span className="text-xs text-emerald-400">Paid</span>}
                    </td>
                  </tr>
                  {openBill === b.id && (
                    <tr>
                      <td colSpan={6} className="bg-surface/50 px-3 py-2">
                        {!bl ? (
                          <span className="text-xs text-muted">Loading…</span>
                        ) : bl.length === 0 ? (
                          <span className="text-xs text-muted">No lines.</span>
                        ) : (
                          <table className="w-full text-xs">
                            <tbody>
                              {bl.map((l) => (
                                <tr key={l.line_no}>
                                  <td className="py-0.5 text-secondary">{acctName(l.account_id)}</td>
                                  <td className="py-0.5 text-right font-mono text-secondary">{money(l.amount)}</td>
                                  <td className="py-0.5 text-right font-mono text-muted">tax {money(l.tax_amount)}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        )}
                      </td>
                    </tr>
                  )}
                  </Fragment>
                  );
                })}
              </tbody>
            </table></div>
          )}
        </section>
      </div>
      )}
    </div>
  );
}

// Pre-fills the outstanding balance so paying-in-full (the common case) is one click; the user can
// still edit the field down for a partial payment. Saves eyeballing the Outstanding column + retyping.
function PayButton({ defaultAmount, onPay, disabled }: { defaultAmount: number; onPay: (amount: number) => void; disabled: boolean }) {
  // toFixed(2) (not Math.floor(defaultAmount*100)/100 — that is float-buggy: 0.29*100 = 28.9999… →
  // floor 28 → wrong $0.28). For realistic 2-decimal money toFixed is exact; the server's over-pay
  // guard + Zod still backstop the (rare) 3-4dp round-up case.
  const [amt, setAmt] = useState(defaultAmount > 0 ? defaultAmount.toFixed(2) : "");
  return (
    <span className="inline-flex items-center gap-1">
      <input aria-label="Amount" value={amt} onChange={(e) => setAmt(e.target.value)} inputMode="decimal" placeholder="Amt" className="w-16 bg-surface rounded px-1.5 py-1 text-xs text-primary border border-default" />
      <button onClick={() => onPay(Number(amt))} disabled={disabled || !amt} className="inline-flex items-center gap-1 text-xs px-2 py-1 rounded bg-brand/20 text-brand disabled:opacity-60">
        <DollarSign className="w-3 h-3" /> Pay
      </button>
    </span>
  );
}

// The deferred sibling of PayButton: same default-to-outstanding convenience, plus the one field that
// distinguishes a schedule from a payment — WHEN. Amount pre-fills to the outstanding balance (edit down
// for a partial), date defaults to today (move it forward for a future-dated instruction). The server
// caps the scheduled total at what the bill still owes (paid + already-scheduled + this ≤ total), so a
// clerk cannot quietly over-commit a bill across several instructions.
function ScheduleButton({ defaultAmount, onSchedule, disabled }: { defaultAmount: number; onSchedule: (amount: number, date: string) => void; disabled: boolean }) {
  const [amt, setAmt] = useState(defaultAmount > 0 ? defaultAmount.toFixed(2) : "");
  const [date, setDate] = useCompanyDayField();
  return (
    <span className="inline-flex items-center gap-1">
      <input aria-label="Amount" value={amt} onChange={(e) => setAmt(e.target.value)} inputMode="decimal" placeholder="Amt" className="w-16 bg-surface rounded px-1.5 py-1 text-xs text-primary border border-default" />
      <input aria-label="Payment date" type="date" value={date} onChange={(e) => setDate(e.target.value)} className="bg-surface rounded px-1.5 py-1 text-xs text-primary border border-default" />
      <button onClick={() => onSchedule(Number(amt), date)} disabled={disabled || !amt || !date} className="inline-flex items-center gap-1 text-xs px-2 py-1 rounded bg-surface-raised text-secondary border border-default disabled:opacity-60">
        <CalendarClock className="w-3 h-3" /> Schedule
      </button>
    </span>
  );
}
