"use client";

import { useEffect, useState, useCallback, useRef } from "react";
import TopBar from "@/components/layout/TopBar";
import FinanceNav from "@/components/finance/FinanceNav";
import FinanceNotSetUp from "@/components/finance/FinanceNotSetUp";
import { formatMoney, parseMoneyInput } from "@/lib/finance/format";
import { useToast } from "@/components/ui/toast";
import { Plus, Play, Power } from "lucide-react";
import { accountsFrom } from "@/lib/finance/accountsFrom";
import FinanceLoadFailed from "@/components/finance/FinanceLoadFailed";
import { getJson } from "@/lib/finance/getJson";
import { sendJson, UNSURE_TITLE, readAgainShows } from "@/lib/http/fetchJson";
import { useLoadFailure } from "@/lib/finance/useLoadFailure";
import FinanceStaleNotice from "@/components/finance/FinanceStaleNotice";
import LoadFailedLine from "@/components/ui/LoadFailedLine";
import { useLatestOnly, SUPERSEDED } from "@/lib/hooks/useLatestOnly";

type Vendor = { id: string; name: string };
type Account = { id: string; code: string; name: string; type: string };
type Template = {
  id: string;
  vendor_id: string;
  description: string;
  account_id: string;
  amount: number;
  frequency: string;
  next_date: string;
  is_active: boolean;
};
const money = formatMoney;

export default function RecurringPage() {
  const toast = useToast();
  const [vendors, setVendors] = useState<Vendor[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [loaded, setLoaded] = useState(false);
  // A failed load is "couldn't load", not "not set up" (2026-11-23; see accountsFrom / FinanceLoadFailed).
  const [loadFailed, setLoadFailed] = useState(false);
  // A load that fails after the first keeps the page and says so in a lasting notice (useLoadFailure).
  const [staleNote, setStaleNote] = useState<string | null>(null);
  const loadFailure = useLoadFailure(loaded, setStaleNote, setLoadFailed);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [busy, setBusy] = useState(false);

  // Only the newest load counts (supervisor 2026-12-24): a Try again that lands after a newer refresh neither sets
  // its older data nor clears the notice over data that may be out of date.
  const latest = useLatestOnly();
  const load = useCallback(async () => {
    const isLatest = latest();
    try {
      setLoadFailed(false);
      const [v, a, t] = await Promise.all([
        getJson("/api/finance/ap/vendors"),
        getJson("/api/finance/accounts"),
        getJson("/api/finance/ap/recurring"),
      ]);
      if (!isLatest()) return SUPERSEDED;
      setVendors(v.vendors ?? []);
      setAccounts(accountsFrom(a));
      setTemplates(t.templates ?? []);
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

  const expenseAccounts = accounts.filter(
    (a) => a.type === "expense" || (a.type === "asset" && !["1000", "1100", "1200"].includes(a.code))
  );
  const [vendor, setVendor] = useState("");
  const [desc, setDesc] = useState("");
  const [account, setAccount] = useState("");
  const [amount, setAmount] = useState("");
  const [freq, setFreq] = useState("monthly");
  const [nextDate, setNextDate] = useState("");

  // A template whose create got no answer and is not in the list read again: while the boxes hold what was sent, Create
  // turns into "Create again anyway" when the list was read and does not show it, and waits with Try again when it could
  // not be read (supervisor round 39, broken 2). A ref latch stops a double click before the re-render. `read`: whether
  // that read worked; `before`: matching templates before the press.
  type SentTemplate = { vendor: string; desc: string; account: string; amount: string; freq: string; nextDate: string };
  const [held, setHeld] = useState<{ sent: SentTemplate; read: boolean; before: number } | null>(null);
  const isHeld =
    held !== null &&
    held.sent.vendor === vendor &&
    held.sent.desc === desc &&
    held.sent.account === account &&
    held.sent.amount === amount &&
    held.sent.freq === freq &&
    held.sent.nextDate === nextDate;
  const creatingRef = useRef(false);
  const create = async () => {
    if (!vendor || !desc || !account || !amount || !nextDate) {
      toast.error("Fill vendor, description, account, amount, and next date");
      return;
    }
    if ((isHeld && !held?.read) || creatingRef.current) return;
    creatingRef.current = true;
    try {
      await createSent({ vendor, desc, account, amount, freq, nextDate });
    } finally {
      creatingRef.current = false;
    }
  };
  // A template counts as this one when its vendor, description and amount are the ones sent.
  const sameTemplateAs = (sent: SentTemplate) => {
    const amt = parseMoneyInput(sent.amount);
    return (t: Template) => t.vendor_id === sent.vendor && t.description === sent.desc && Math.abs(Number(t.amount) - amt) < 0.005;
  };
  // Only boxes still holding what was sent are cleared: words typed while it saved stay (sweep 2026-12-25).
  const clearSentTemplate = (sent: SentTemplate) => {
    setHeld(null);
    setDesc((v) => (v === sent.desc ? "" : v));
    setAmount((v) => (v === sent.amount ? "" : v));
  };
  // After no answer, and from Try again: a new matching template in the list read again means it was created.
  const settleTemplate = async (sent: SentTemplate, before: number): Promise<boolean> => {
    const landed = await readAgainShows("/api/finance/ap/recurring", (b) => ((b.templates ?? []) as Template[]).filter(sameTemplateAs(sent)).length > before);
    void load();
    if (landed) {
      clearSentTemplate(sent);
      toast.success("Recurring template created", "The server was slow to answer, but the template is in the list.");
      return true;
    }
    setHeld({ sent, read: landed === false, before });
    return false;
  };
  const createSent = async (sent: SentTemplate) => {
    const amt = parseMoneyInput(sent.amount);
    const before = templates.filter(sameTemplateAs(sent)).length;
    const clearSent = () => clearSentTemplate(sent);
    setBusy(true);
    const res = await sendJson("/api/finance/ap/recurring", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ vendorId: sent.vendor, description: sent.desc, accountId: sent.account, amount: amt, frequency: sent.freq, nextDate: sent.nextDate }),
    });
    const j = res.j;
    setBusy(false);
    if (res.ok) {
      clearSent();
      toast.success("Recurring template created");
      void load();
    } else if (res.unknown) {
      if (!(await settleTemplate(sent, before))) toast.error(UNSURE_TITLE, j?.error ?? "");
    } else toast.error("Couldn't create template", j?.error ?? "");
  };

  const act = async (t: Template, action: "generate" | "toggle") => {
    setBusy(true);
    const res = await sendJson(`/api/finance/ap/recurring/${t.id}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(action === "toggle" ? { action, active: !t.is_active } : { action }),
    });
    const j = res.j;
    setBusy(false);
    if (res.ok) {
      toast.success(action === "generate" ? "Draft bill generated (approve it on Payable)" : t.is_active ? "Paused" : "Resumed");
      void load();
    } else { if (res.unknown) void load(); toast.error(res.unknown ? UNSURE_TITLE : `Couldn't ${action}`, j?.error ?? ""); }
  };

  if (loadFailed) return <FinanceLoadFailed feature="Recurring Bills" reason={staleNote} />;

  if (loaded && accounts.length === 0)
    return (
      <div className="min-h-screen bg-base">
        <TopBar title="Recurring Bills" subtitle="Rent, subscriptions, utilities — templates that generate bills" />
        <FinanceNav />
        <FinanceNotSetUp feature="Recurring Bills" />
      </div>
    );

  // Until the first answer the page says it is loading: drawn early, its empty lists and zero totals would claim there
  // is nothing here for the moment before the data lands (finance review 2026-12-24).
  if (!loaded)
    return (
      <div className="min-h-screen bg-base">
        <TopBar title="Recurring Bills" subtitle="Rent, subscriptions, utilities — templates that generate bills" />
        <FinanceNav />
        <p role="status" className="p-4 md:p-6 max-w-5xl mx-auto text-xs text-muted">Loading Recurring Bills…</p>
      </div>
    );

  return (
    <div className="min-h-screen bg-base">
      <TopBar title="Recurring Bills" subtitle="Rent, subscriptions, utilities — templates that generate bills" />
      <FinanceNav />
      <FinanceStaleNotice reason={staleNote} onRetry={() => load()} />
      <div className="p-4 md:p-6 space-y-6 max-w-5xl mx-auto">
        <p className="text-xs text-muted">
          A template generates a <strong>draft bill</strong> each period (then approve → post → pay on
          Payable). Use <strong>Generate now</strong> to create the next one manually; automatic
          generation runs when a scheduled job is wired (dormant until then).
        </p>

        <section className="glass-card p-5">
          <h2 className="text-sm font-semibold text-primary mb-3">New recurring template</h2>
          <div className="grid grid-cols-2 md:grid-cols-6 gap-2">
            <select aria-label="Vendor" value={vendor} onChange={(e) => setVendor(e.target.value)} className="bg-surface rounded-lg px-2 py-2 text-sm text-primary border border-default">
              <option value="">Vendor…</option>
              {vendors.map((v) => (<option key={v.id} value={v.id}>{v.name}</option>))}
            </select>
            <input aria-label="Description" value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="Description" className="md:col-span-2 bg-surface rounded-lg px-2 py-2 text-sm text-primary border border-default" />
            <select aria-label="Account" value={account} onChange={(e) => setAccount(e.target.value)} className="bg-surface rounded-lg px-2 py-2 text-sm text-primary border border-default">
              <option value="">Account…</option>
              {expenseAccounts.map((a) => (<option key={a.id} value={a.id}>{a.code} {a.name}</option>))}
            </select>
            <input aria-label="Amount" value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" placeholder="Amount" className="bg-surface rounded-lg px-2 py-2 text-sm text-primary border border-default" />
            <select aria-label="Frequency" value={freq} onChange={(e) => setFreq(e.target.value)} className="bg-surface rounded-lg px-2 py-2 text-sm text-primary border border-default">
              {["weekly", "monthly", "quarterly", "annual"].map((f) => (<option key={f} value={f}>{f}</option>))}
            </select>
          </div>
          <div className="flex items-center gap-2 mt-2">
            <label className="text-xs text-muted">Next date</label>
            <input aria-label="Next date" type="date" value={nextDate} onChange={(e) => setNextDate(e.target.value)} className="bg-surface rounded-lg px-2 py-2 text-sm text-primary border border-default" />
            <button onClick={create} disabled={busy || (isHeld && !held?.read)} className="inline-flex items-center gap-1 px-3 py-2 rounded-lg bg-brand text-black text-sm font-medium disabled:opacity-60">
              <Plus className="w-4 h-4" /> {isHeld && held?.read ? "Create again anyway" : "Create"}
            </button>
          </div>
          {isHeld && held && (held.read ? (
            <p role="status" className="text-[11px] text-amber-300 mt-2">
              The server did not answer, and this template is not in the list read just now, so it was probably not created: pressing Create again anyway sends it once more.
            </p>
          ) : (
            <LoadFailedLine onRetry={() => settleTemplate(held.sent, held.before)} className="text-[11px] text-amber-300 mt-2">
              The server did not answer, so this template may have been created, and the list could not be read again. Check in a moment: creating it again would file it twice if the first one went.
            </LoadFailedLine>
          ))}
        </section>

        <section className="glass-card p-5">
          <h2 className="text-sm font-semibold text-primary mb-3">Templates</h2>
          {templates.length === 0 ? (
            <p className="text-xs text-muted">No recurring templates yet.</p>
          ) : (
            <div className="overflow-x-auto"><table className="w-full text-sm">
              <thead>
                <tr className="border-b border-default text-muted text-xs uppercase tracking-wider">
                  <th className="text-left pb-2 pr-3">Description</th>
                  <th className="text-right pb-2 pr-3">Amount</th>
                  <th className="text-left pb-2 pr-3">Frequency</th>
                  <th className="text-left pb-2 pr-3">Next</th>
                  <th className="text-right pb-2">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-default">
                {templates.map((t) => (
                  <tr key={t.id} className={t.is_active ? "" : "opacity-50"}>
                    <td className="py-2 pr-3 text-primary">{t.description}</td>
                    <td className="py-2 pr-3 text-right font-mono text-secondary">{money(t.amount)}</td>
                    <td className="py-2 pr-3 text-secondary">{t.frequency}</td>
                    <td className="py-2 pr-3 font-mono text-muted text-xs">{t.next_date}</td>
                    <td className="py-2 text-right space-x-1">
                      {t.is_active && (
                        <button onClick={() => act(t, "generate")} disabled={busy} className="inline-flex items-center gap-1 text-xs px-2 py-1 rounded bg-brand/20 text-brand disabled:opacity-60">
                          <Play className="w-3 h-3" /> Generate now
                        </button>
                      )}
                      <button onClick={() => act(t, "toggle")} disabled={busy} className="inline-flex items-center gap-1 text-xs px-2 py-1 rounded bg-surface-raised text-secondary disabled:opacity-60">
                        <Power className="w-3 h-3" /> {t.is_active ? "Pause" : "Resume"}
                      </button>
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
