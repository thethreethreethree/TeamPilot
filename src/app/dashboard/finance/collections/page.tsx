"use client";

import { useEffect, useState, useCallback } from "react";
import TopBar from "@/components/layout/TopBar";
import FinanceNav from "@/components/finance/FinanceNav";
import FinanceLoadFailed from "@/components/finance/FinanceLoadFailed";
import { formatMoney } from "@/lib/finance/format";
import { useToast } from "@/components/ui/toast";
import { PhoneCall, Mail, AlertTriangle } from "lucide-react";
import { sendJson } from "@/lib/http/fetchJson";
import { namingSignedOut } from "@/lib/http/signedOut";
import { useBusyLatch } from "@/lib/hooks/useSubmitLatch";
import { loadErrorSuffix } from "@/lib/finance/loadErrorText";
import { useLoadFailure, useRefusedLoad } from "@/lib/finance/useLoadFailure";
import LoadFailedLine from "@/components/ui/LoadFailedLine";
import { useLatestOnly, SUPERSEDED } from "@/lib/hooks/useLatestOnly";

/**
 * Collections — chasing what customers owe.
 *
 * THE COLUMN THAT MATTERS IS THE ONE MOST COLLECTIONS SCREENS DO NOT HAVE.
 * An overdue list tells you who is late. It does not tell you whether anyone has DONE anything about
 * it — and that omission is invisible precisely because the list looks complete. So this page shows two
 * numbers per invoice: the stage the escalation ladder says has been REACHED, and the highest stage a
 * human has actually ACTIONED. The gap between them is the collections backlog. An invoice 40 days
 * overdue with one gentle reminder sent is not "in collections"; it is being ignored politely, and the
 * only way that becomes visible is by showing both numbers side by side.
 *
 * RECORDING IS NOT SENDING, AND THE PAGE SAYS SO.
 * Pressing "Record chase" writes an append-only evidence row: this stage, this channel, this person,
 * this moment. It does NOT send an email. If the button implied it did, the record would be a claim
 * about the outside world the system never made good on — and that record is exactly what gets produced
 * in a dispute. So the button says "Record", the helper text says the system does not send, and the
 * honesty is preserved where it costs something.
 */

type Policy = { id: string; stage: number; days_overdue: number; label: string; channel: string; is_active: boolean };
type Row = {
  invoice_id: string;
  invoice_number: string | null;
  customer_name: string | null;
  due_date: string;
  currency: string;
  outstanding: number;
  days_overdue: number;
  stage_due: number | null;
  stage_actioned: number | null;
  last_action_at: string | null;
};

export default function CollectionsPage() {
  // A create runs once: a double-click no longer makes two (2026-12-15).
  const latch = useBusyLatch();
  const toast = useToast();
  // A failed load is "couldn't load", not "not set up" (2026-11-23; see FinanceLoadFailed).
  const [loadFailed, setLoadFailed] = useState(false);
  const [rows, setRows] = useState<Row[]>([]);
  // THE LADDER. Without a policy, stage_due is always null and this page is INERT — an empty collections
  // list that looks perfectly healthy. That is the worst way for a feature to fail, so the page has to be
  // able to say "nothing is being chased because you haven't told us how to chase."
  const [policies, setPolicies] = useState<Policy[]>([]);
  // The ladder couldn't be read: never shown as "no ladder" (audit 2026-12-16).
  const [policiesFailed, setPoliciesFailed] = useState(false);
  const [pStage, setPStage] = useState("1");
  const [pDays, setPDays] = useState("7");
  const [pLabel, setPLabel] = useState("");
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  // A load that fails after the first keeps what is on screen under the banner (useLoadFailure).
  const loadFailure = useLoadFailure(loaded, setLoadError, setLoadFailed);
  const refused = useRefusedLoad(loaded, setLoadError);
  const [busy, setBusy] = useState<string | null>(null);

  // Only the newest load counts (supervisor 2026-12-24): a Try again that lands after a newer refresh neither sets
  // its older data nor clears the notice over data that may be out of date.
  const latest = useLatestOnly();
  const load = useCallback(async () => {
    const isLatest = latest();
    try {
      const res = await fetch("/api/finance/ar/dunning");
      const j = namingSignedOut(res.status, await res.json());
      if (!isLatest()) return SUPERSEDED;
      // An empty collections list is a CLAIM: "nobody owes us anything late." If the read actually failed,
      // that claim is false and dangerously reassuring — so a failure is never rendered as an empty list.
      if (j.error) {
        refused(j.error);
        return;
      }
      // A refused answer that names no error (a gateway's {"message": …}) is a failed load, not an empty list.
      if (!res.ok) throw new Error(`load ${res.status}`);
      setLoadError(null);
      setRows(j.worklist ?? []);
      setPolicies(j.policies ?? []);
      setPoliciesFailed(!!j.policiesFailed);
      setLoaded(true);
    } catch (e) {
      // A failure of a read a newer one has replaced is not this page's state.
      if (isLatest()) throw e;
      return SUPERSEDED;
    }
  }, [refused, latest]);

  useEffect(() => {
    load().catch(loadFailure);
  }, [load, loadFailure]);

  async function record(inv: Row, channel: "email" | "phone") {
    setBusy(inv.invoice_id);
    try {
      // Record the stage the ladder says is due — not the next one up. We are recording what was done
      // about the position the invoice is actually in.
      const stage = inv.stage_due ?? (inv.stage_actioned ?? 0) + 1;
      const res = await sendJson("/api/finance/ar/dunning", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ invoiceId: inv.invoice_id, stage, channel }),
      });
      const j = res.j;
      if (!res.ok) { if (res.unknown) void load().catch(loadFailure); return toast.error(j.error ?? "Could not record the action."); }
      toast.success("Chase recorded", "This is a permanent record — it cannot be edited or deleted.");
      void load().catch(loadFailure);
    } finally {
      setBusy(null);
    }
  }

  if (loadFailed) return <FinanceLoadFailed feature="Collections" reason={loadError} />;

  const totalOverdue = rows.reduce((s, r) => s + Number(r.outstanding || 0), 0);
  // The backlog: invoices where the ladder has moved on and nobody has followed it.
  const behind = rows.filter((r) => (r.stage_due ?? 0) > (r.stage_actioned ?? 0));
  const behindTotal = behind.reduce((s, r) => s + Number(r.outstanding || 0), 0);

  return (
    <>
      <TopBar title="Collections" />
      <FinanceNav />
      <main className="mx-auto max-w-6xl px-4 py-6 space-y-6">
        {loadError && (
          <LoadFailedLine onRetry={() => load().catch(loadFailure)} className="rounded-lg border border-red-300 bg-red-50 p-4 text-sm text-red-800">
            Could not load the collections worklist{loadErrorSuffix(loadError, "the collections worklist")}. This is <strong>not</strong> the same as
            nobody owing you anything.
          </LoadFailedLine>
        )}

        {/* Data shows only after a load succeeded: before it, or after a failed one, an empty list or a $0.00 total would
            claim there is nothing (review 2026-12-17). */}
        {!loaded ? (
          !loadError && <p className="text-sm text-neutral-500" role="status">Loading collections…</p>
        ) : (
        <>
        {/* THE HONEST EMPTY STATE. An empty collections list with no ladder does not mean "nobody is late"
            — it means NOTHING IS BEING CHASED, and the page says which. A page that stayed silent here
            would look healthy while the company quietly stopped collecting its own money. */}
        {/* Said even under the page banner (supervisor 2026-12-24): the ladder was never loaded, so "what is shown is
            from the last load" is not true of it, and without this line an empty ladder with Add step ready showed. */}
        {policiesFailed && (
          <LoadFailedLine onRetry={() => load().catch(loadFailure)} className="rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
            Couldn&apos;t load your escalation ladder just now, so the stages below may be missing. Try again before
            adding a step.
          </LoadFailedLine>
        )}
        {!loadError && !policiesFailed && policies.length === 0 && (
          <div className="rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
            <div className="font-semibold">Nothing is being chased.</div>
            <p className="mt-1">
              You haven&apos;t set an escalation ladder, so no invoice is ever marked as due for a chase — no
              matter how late it gets. This page will stay empty and look healthy.{" "}
              <strong>We haven&apos;t invented a ladder for you</strong>: how you speak to a customer who owes
              you money is your decision, not ours. Set the first step below.
            </p>
          </div>
        )}

        <section className="rounded-lg border border-neutral-200 p-4">
          <div className="text-sm font-medium">Escalation ladder</div>
          <p className="mt-1 text-xs text-neutral-500">
            What should happen, and how many days after the due date. An invoice reaches a stage when it
            passes that many days overdue — and stays on the list until someone records that they acted.
          </p>
          <ul className="mt-3 space-y-1">
            {policies.map((p) => (
              <li key={p.id} className="flex items-center justify-between text-sm">
                <span>
                  <strong>Step {p.stage}</strong> · {p.label}{" "}
                  <span className="text-neutral-500">
                    — {p.days_overdue} days overdue, by {p.channel}
                  </span>
                </span>
                <button
                  type="button"
                  // One removal at a time (review 2026-12-17): a second click on a step already gone said it failed.
                  onClick={() => void latch.run(async () => {
                    const res = await sendJson(`/api/finance/ar/dunning?id=${p.id}`, { method: "DELETE" });
                    if (!res.ok) { if (res.unknown) await load().catch(loadFailure); return void toast.error(res.unknown ? res.j.error : "Could not remove that step."); }
                    await load().catch(loadFailure);
                  })}
                  disabled={latch.busy}
                  className="text-xs text-muted hover:text-red-600 disabled:opacity-50"
                >
                  Remove
                </button>
              </li>
            ))}
          </ul>
          <div className="mt-3 flex flex-wrap items-end gap-2">
            <label className="text-xs text-neutral-600">
              Step
              <input value={pStage} onChange={(e) => setPStage(e.target.value)} inputMode="numeric"
                className="mt-1 block w-14 rounded-md border border-neutral-300 px-2 py-1.5 text-sm" />
            </label>
            <label className="text-xs text-neutral-600">
              Days overdue
              <input value={pDays} onChange={(e) => setPDays(e.target.value)} inputMode="numeric"
                className="mt-1 block w-20 rounded-md border border-neutral-300 px-2 py-1.5 text-sm" />
            </label>
            <label className="text-xs text-neutral-600">
              What happens
              <input value={pLabel} onChange={(e) => setPLabel(e.target.value)} placeholder="Gentle reminder"
                className="mt-1 block w-48 rounded-md border border-neutral-300 px-2 py-1.5 text-sm" />
            </label>
            <button
              onClick={() => void latch.run(async () => {
                const stage = Number(pStage), days = Number(pDays);
                if (!Number.isInteger(stage) || stage < 1) return toast.error("Step must be 1 or more.");
                if (!Number.isInteger(days) || days < 0) return toast.error("Days overdue must be 0 or more.");
                if (!pLabel.trim()) return toast.error("Say what happens at this step.");
                const sentLabel = pLabel.trim();
                const res = await sendJson("/api/finance/ar/dunning", {
                  method: "PUT",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ action: "policy", stage, daysOverdue: days, label: sentLabel }),
                });
                const j = res.j;
                if (!res.ok) { if (res.unknown) void load().catch(loadFailure); return toast.error(j.error ?? "Could not add that step."); }
                // Only a box still holding the step sent is cleared: words typed while it saved stay (sweep 2026-12-25).
                setPLabel((v) => (v.trim() === sentLabel ? "" : v));
                toast.success("Step added", "Invoices past this point are now flagged for a chase.");
                void load().catch(loadFailure);
              })} disabled={latch.busy}
              className="rounded-md bg-neutral-900 px-3 py-1.5 text-sm text-white disabled:opacity-50"
            >
              Add step
            </button>
          </div>
        </section>

        <section className="grid gap-4 sm:grid-cols-2">
          <div className="rounded-lg border border-neutral-200 p-4">
            <div className="text-xs uppercase tracking-wide text-neutral-500">Overdue</div>
            <div className="mt-1 text-3xl font-bold tabular-nums">{formatMoney(totalOverdue)}</div>
            <p className="mt-1 text-sm text-neutral-600">
              Across {rows.length} invoice{rows.length === 1 ? "" : "s"}, net of receipts and credit notes.
            </p>
          </div>

          {/* The number nobody else shows: money that is late AND unchased. */}
          <div
            className={`rounded-lg border p-4 ${
              behindTotal > 0 ? "border-amber-300 bg-amber-50/50" : "border-neutral-200"
            }`}
          >
            <div className="text-xs uppercase tracking-wide text-neutral-500">Behind on chasing</div>
            <div
              className={`mt-1 text-3xl font-bold tabular-nums ${
                behindTotal > 0 ? "text-amber-700" : "text-neutral-900"
              }`}
            >
              {formatMoney(behindTotal)}
            </div>
            <p className="mt-1 text-sm text-neutral-600">
              {behind.length === 0
                ? "Every overdue invoice has been chased to the stage it has reached."
                : `${behind.length} invoice${behind.length === 1 ? " has" : "s have"} reached a stage nobody has acted on.`}
            </p>
          </div>
        </section>

        <section className="overflow-x-auto rounded-lg border border-neutral-200">
          <table className="w-full text-sm">
            <thead className="bg-neutral-50 text-left text-neutral-600">
              <tr>
                <th className="px-3 py-2">Invoice</th>
                <th className="px-3 py-2">Customer</th>
                <th className="px-3 py-2 text-right">Outstanding</th>
                <th className="px-3 py-2 text-right">Days late</th>
                <th className="px-3 py-2">Stage due / done</th>
                <th className="px-3 py-2">Record a chase</th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-3 py-10 text-center text-neutral-500">
                    Nothing overdue.
                  </td>
                </tr>
              )}
              {rows.map((r) => {
                const isBehind = (r.stage_due ?? 0) > (r.stage_actioned ?? 0);
                return (
                  <tr key={r.invoice_id} className={`border-t border-neutral-100 ${isBehind ? "bg-amber-50/40" : ""}`}>
                    <td className="px-3 py-2 font-medium">{r.invoice_number ?? "—"}</td>
                    <td className="px-3 py-2">{r.customer_name ?? "—"}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{formatMoney(r.outstanding)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{r.days_overdue}</td>
                    <td className="px-3 py-2">
                      <span className="inline-flex items-center gap-1.5">
                        {isBehind && <AlertTriangle size={14} className="text-amber-700" />}
                        <span className={isBehind ? "font-medium text-amber-800" : "text-neutral-700"}>
                          {r.stage_due ?? 0} / {r.stage_actioned ?? 0}
                        </span>
                      </span>
                    </td>
                    <td className="px-3 py-2">
                      <div className="flex items-center gap-1">
                        <button
                          onClick={() => record(r, "email")}
                          disabled={busy === r.invoice_id}
                          className="inline-flex items-center gap-1 rounded-md border border-neutral-300 px-2 py-1 text-xs disabled:opacity-50"
                        >
                          <Mail size={12} /> Email
                        </button>
                        <button
                          onClick={() => record(r, "phone")}
                          disabled={busy === r.invoice_id}
                          className="inline-flex items-center gap-1 rounded-md border border-neutral-300 px-2 py-1 text-xs disabled:opacity-50"
                        >
                          <PhoneCall size={12} /> Call
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>

        {/* The honesty that costs something: the button records, it does not send. */}
        <p className="text-xs text-neutral-500">
          Recording a chase writes a permanent, uneditable record of what was done, by whom, and when — the
          evidence you would rely on in a dispute. It does <strong>not</strong> send the email or place the
          call; you do that, then record it here. A system that logged &quot;notice sent&quot; without sending one
          would be producing false evidence.
        </p>
        </>
        )}
      </main>
    </>
  );
}
