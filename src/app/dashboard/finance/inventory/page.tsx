"use client";

import { useEffect, useState, useCallback, useRef } from "react";
import TopBar from "@/components/layout/TopBar";
import FinanceNav from "@/components/finance/FinanceNav";
import FinanceLoadFailed from "@/components/finance/FinanceLoadFailed";
import { formatMoney, parseMoneyInput } from "@/lib/finance/format";
import { useToast } from "@/components/ui/toast";
import { usePromptDialog } from "@/components/ui/usePromptDialog";
import { Package, AlertTriangle, Plus } from "lucide-react";
import { sendJson, fetchJson, UNSURE_TITLE } from "@/lib/http/fetchJson";
import { namingSignedOut } from "@/lib/http/signedOut";
import { inventoryRequestBody, type InventoryAction } from "@/lib/finance/inventoryRequest";
import { loadErrorSuffix } from "@/lib/finance/loadErrorText";
import { useLoadFailure, useRefusedLoad } from "@/lib/finance/useLoadFailure";
import LoadFailedLine from "@/components/ui/LoadFailedLine";
import { useLatestOnly, SUPERSEDED } from "@/lib/hooks/useLatestOnly";

/**
 * Inventory — weighted average, perpetual.
 *
 * THE PAGE WILL NOT LET YOU SELL STOCK YOU DO NOT HAVE, AND IT DOES NOT APOLOGISE FOR IT.
 *
 * The tempting behaviour is to let the sale through and sort it out later — the customer is waiting, the
 * warehouse probably has it, the count is probably stale. Every inventory system that does this ends up
 * with a negative inventory balance: an asset account holding less than nothing, and a COGS figure computed
 * against the average cost of stock that never existed. A fabricated number, in the ledger, permanently.
 * And the books balance, so nothing ever objects.
 *
 * So the refusal is the database's, and this page simply shows it: "Only 6 are on hand — receive the stock
 * first, or record an adjustment if the count is wrong." That names both honest paths and offers no
 * dishonest one.
 *
 * SHRINKAGE HAS ITS OWN ACCOUNT (5900), NEVER COGS. Stock written off is not the cost of a sale — it is the
 * cost of a loss, and burying it inside COGS makes theft indistinguishable from a good month of trading.
 */

type Item = {
  id: string;
  sku: string;
  name: string;
  qty_on_hand: number;
  avg_cost: number;
  is_active: boolean;
};
type Disc = { item_id: string; sku: string; discrepancy: number; stated_value: number };
type Shrink = { month: string; write_offs: number; units_lost: number; value_lost: number };
/** One of my movements of an item (0180's ledger), read after a posting got no answer (review round 41). */
type Movement = { id: string; kind: string; qty: number | string; unit_cost: number | string; occurred_at: string; reason?: string | null };
/** How long before the server's estimate of the press a movement may be dated and still be this press's (the trip there). */
const PRESS_SKEW_MS = 30_000;
/**
 * A number as numeric(19,4) stores it (sweep 2026-12-25): the ledger rounds half away from zero on the decimal the
 * request carried, so a unit cost sent as 2.00005 is kept as 2.0001. Compared in the page's floating point instead, the
 * two differed by exactly the tolerance and a receipt that went in read as "not posted", offering a second receipt.
 * The decimal is the one JSON.stringify sends (the shortest that reads back as the same number), rounded as text.
 */
function asStored(n: number): number {
  const m = /^(-?)(\d+)(?:\.(\d+))?$/.exec(String(n));
  if (!m) return Math.round(n * 10_000) / 10_000;
  const [, sign, whole, frac = ""] = m;
  if (frac.length <= 4) return n;
  let digits = BigInt(whole + frac.slice(0, 4));
  if (frac.charCodeAt(4) >= 53) digits += BigInt(1);
  return Number(`${sign}${digits / BigInt(10_000)}.${String(digits % BigInt(10_000)).padStart(4, "0")}`);
}
/** Whether a movement's stored number is the one sent, as the ledger stored it. */
const sameStored = (stored: number | string, sent: number) => Math.abs(Number(stored) - asStored(sent)) < 0.00005;
type MissingCogs = { invoice_id: string; invoice_number: string; invoice_date: string; stock_lines: number };

export default function InventoryPage() {
  const toast = useToast();
  const [ask, promptDialog] = usePromptDialog();
  // A failed load is "couldn't load", not "not set up" (2026-11-23; see FinanceLoadFailed).
  const [loadFailed, setLoadFailed] = useState(false);
  const [items, setItems] = useState<Item[]>([]);
  const [discrepancies, setDiscrepancies] = useState<Disc[]>([]);
  const [shrinkage, setShrinkage] = useState<Shrink[]>([]);
  const [missingCogs, setMissingCogs] = useState<MissingCogs[]>([]);
  const [periodId, setPeriodId] = useState<string | null>(null);
  // The company's day the open period was chosen for (the ledger dates inventory entries on it).
  const [ledgerDay, setLedgerDay] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  // A load that fails after the first keeps what is on screen under the banner (useLoadFailure).
  const loadFailure = useLoadFailure(loaded, setLoadError, setLoadFailed);
  const refused = useRefusedLoad(loaded, setLoadError);
  const [busy, setBusy] = useState(false);

  const [sku, setSku] = useState("");
  const [name, setName] = useState("");
  const [qty, setQty] = useState<Record<string, string>>({});
  const [cost, setCost] = useState<Record<string, string>>({});
  // The rows whose Receive or Sell got no answer and may be posted: their buttons wait until that row's quantity or cost
  // is changed, so the same posting is never one stray press from going in twice (cross-exam round 30). Each row is held
  // on its own: a second unsure row never frees the first (cross-exam round 31).
  // Each row remembers the numbers it sent, and is held only while its boxes still hold them: a flag set after the
  // answer landed on numbers typed while it posted, which were never sent (supervisor round 33).
  // After no answer the item's movements are read again (supervisor round 39, broken 2: the only way out was to change the
  // quantity, a wrong figure on a ledger). The stock on hand was the first judge, but a colleague's movement moves it too
  // (review round 41): their sale read as mine posted, and my receipt plus their sale as nothing posted. So the judge is
  // my own movement in the ledger: this kind, this quantity (and unit cost for a receipt), posted by me. `read`:
  // "checking" while that read runs; "absent" when there is none since the press, so "<Receive|Sell> again anyway" sends
  // the same posting; "unclear" when a matching one of mine is dated just before the press, so the read cannot tell
  // whether it is this one; "failed" when the read failed, which waits with Try again. `at` is the press time.
  type RowSent = { qty: string; cost?: string; kind: "receive" | "sell"; delta: number; unitCost?: number; at: number };
  const [unsureRows, setUnsureRows] = useState<ReadonlyMap<string, RowSent & { read: "checking" | "absent" | "unclear" | "failed" }>>(() => new Map());
  const holdRow = (id: string, sent: RowSent & { read: "checking" | "absent" | "unclear" | "failed" }) => setUnsureRows((s) => new Map(s).set(id, sent));
  const releaseRow = (id: string) =>
    setUnsureRows((s) => {
      if (!s.has(id)) return s;
      const next = new Map(s);
      next.delete(id);
      return next;
    });
  const rowHeld = (id: string) => {
    const sent = unsureRows.get(id);
    if (!sent) return false;
    return (qty[id] ?? "") === sent.qty && (sent.cost === undefined || (cost[id] ?? "") === sent.cost);
  };
  // A posting that went in clears its row, so the same numbers are not left one press from going in again. Only a box
  // still holding what was sent is cleared: the row stays editable while it posts, and a number typed meanwhile is the
  // person's next one (cross-exam round 32, D5). A Sell sends no cost, so it leaves the cost box alone.
  const clearRow = (id: string, sentQty: string, sentCost?: string) => {
    releaseRow(id);
    setQty((q) => (q[id] === sentQty ? { ...q, [id]: "" } : q));
    if (sentCost !== undefined) setCost((c) => (c[id] === sentCost ? { ...c, [id]: "" } : c));
  };
  const settleRow = (id: string, r: boolean | "unsure", sent: RowSent) => {
    if (r === "unsure") return void settleUnsureRow(id, sent);
    if (r === true) clearRow(id, sent.qty, sent.cost);
  };
  // My movements of one item since a little before the press, and the server's time of the press; null when the read failed.
  const readMyMovements = async (id: string, at: number): Promise<{ movements: Movement[]; pressAt: number } | null> => {
    try {
      const j = await fetchJson<{ movements?: unknown; pressAt?: unknown }>(
        `/api/finance/inventory/movements?item=${encodeURIComponent(id)}&ageMs=${Math.max(0, Date.now() - at)}`,
        { cache: "no-store" },
      );
      const pressAt = typeof j.pressAt === "string" ? Date.parse(j.pressAt) : NaN;
      return Array.isArray(j.movements) && Number.isFinite(pressAt) ? { movements: j.movements as Movement[], pressAt } : null;
    } catch {
      return null;
    }
  };
  // The items read again, or null when the read failed.
  const readItems = async (): Promise<Item[] | null> => {
    try {
      const j = await fetchJson<{ items?: unknown }>("/api/finance/inventory", { cache: "no-store" });
      return Array.isArray(j.items) ? (j.items as Item[]) : null;
    } catch {
      return null;
    }
  };
  // After no answer, and from Try again: a movement of mine matching this posting, dated at or after the press (less
  // PRESS_SKEW_MS for the request's trip), means it went in; one dated earlier may be another posting of mine, so it is
  // "unclear" and never called this one (review round 41). From Try again the failed line stays up while it reads, so a
  // second failure is announced on it.
  const settleUnsureRow = async (id: string, sent: RowSent, showChecking = true): Promise<void> => {
    if (showChecking) holdRow(id, { ...sent, read: "checking" });
    const read = await readMyMovements(id, sent.at);
    if (!read) return holdRow(id, { ...sent, read: "failed" });
    const same = read.movements.filter(
      (m) =>
        m.kind === (sent.kind === "receive" ? "receipt" : "sale") &&
        sameStored(m.qty, sent.delta) &&
        (sent.unitCost === undefined || sameStored(m.unit_cost, sent.unitCost)),
    );
    if (same.some((m) => Date.parse(m.occurred_at) >= read.pressAt - PRESS_SKEW_MS)) {
      clearRow(id, sent.qty, sent.cost);
      refresh();
      toast.success(sent.kind === "receive" ? "Stock received" : "Sale posted", "The server was slow to answer, but the stock movements show it.");
      return;
    }
    holdRow(id, { ...sent, read: same.length > 0 ? "unclear" : "absent" });
  };
  // Which posting the row may send once more, deliberately: none while held with no read to go on.
  const rowAgain = (id: string): "receive" | "sell" | null => {
    const u = unsureRows.get(id);
    return u && rowHeld(id) && (u.read === "absent" || u.read === "unclear") ? u.kind : null;
  };
  // An Add item with no answer that the items read again do not show: a line says so while the boxes hold what was sent,
  // and Add item stays free. The SKU is unique per company (0180), so a second press can only be refused with the route's
  // sentence, never add the item twice (supervisor round 39, broken 2). `read`: "absent" (read, not there), "failed",
  // "taken" (the SKU was in the list before the press, so this press cannot have added it, review round 41), "other"
  // (the SKU is there now under another name, so it is someone else's item, not this press's).
  const [addNote, setAddNote] = useState<{ sku: string; name: string; read: "absent" | "failed" | "taken" | "other" } | null>(null);
  const addNoteShown = addNote !== null && addNote.sku === sku.trim() && addNote.name === name.trim();
  const postingRef = useRef(false);

  // Only the newest load counts: the banner's Try again can overlap a refresh after an action, and an older answer must
  // neither set its data nor clear the banner over data that may be out of date.
  const latest = useLatestOnly();
  const load = useCallback(async () => {
    const isLatest = latest();
    try {
      const res = await fetch("/api/finance/inventory");
      const j = namingSignedOut(res.status, await res.json());
      if (!isLatest()) return SUPERSEDED;
      if (!res.ok || j.error) {
        refused(j.error ?? "Could not load inventory.");
        return;
      }
      setLoadError(null);
      setLoaded(true);
      setItems(j.items ?? []);
      setDiscrepancies(j.discrepancies ?? []);
      setShrinkage(j.shrinkage ?? []);
      setMissingCogs(j.missingCogs ?? []);
      setPeriodId(j.openPeriodId ?? null);
      setLedgerDay(typeof j.today === "string" ? j.today : null);
    } catch (e) {
      // A failure of a read a newer one has replaced is not this page's state.
      if (isLatest()) throw e;
      return SUPERSEDED;
    }
  }, [refused, latest]);

  useEffect(() => {
    load().catch(loadFailure);
  }, [load, loadFailure]);

  // A refresh after the first load keeps the page and what the person has typed (cross-examination 2026-12-24): a
  // failure says so in the banner over the last good data, instead of replacing the page with the failure screen.
  // Through useLoadFailure, so a refresh that fails before the first load ever answered shows the full panel instead
  // of claiming there is a "last loaded" view (cross-examination 2026-12-24).
  const refresh = useCallback(() => {
    load().catch(loadFailure);
  }, [load, loadFailure]);

  // The open period is the one holding today, read when the page loads. A tab left open past midnight would still
  // offer yesterday's period, and the ledger refuses an entry dated outside it (supervisor 2026-12-24). So coming back
  // to the tab reads the period again.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible") refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [refresh]);

  // Resolves true only when the server accepted the action, so a form clears on success and keeps its input on failure;
  // "unsure" when there was no answer (it may be posted).
  async function post(action: InventoryAction, ok: string): Promise<boolean | "unsure"> {
    const req = inventoryRequestBody(action, periodId);
    if ("needsPeriod" in req) {
      toast.error(
        ledgerDay ? `No open period holds ${ledgerDay}` : "No open period for today",
        `Inventory posts to the ledger dated on the company's day${ledgerDay ? `, which is ${ledgerDay}` : ""}, so that date must fall in an open period. Open or create the matching period in Finance → Periods, then try again.`,
      );
      return false;
    }
    // A double click posts once: the state flag disables the buttons a render too late (supervisor round 39, broken 2).
    if (postingRef.current) return false;
    postingRef.current = true;
    setBusy(true);
    try {
      const res = await sendJson("/api/finance/inventory", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(req.body),
      });
      const j = res.j;
      // No answer: the posting may be in the ledger. Say so, read the stock again, and keep the form, so the person
      // checks the stock on hand before posting a second time (cross-exam round 29).
      if (res.unknown) {
        toast.error(UNSURE_TITLE, "The server did not answer, so this may have been posted. Check the stock on hand below before posting it again.");
        refresh();
        return "unsure";
      }
      // The database's message is the useful one — it names the quantity actually on hand.
      if (!res.ok) {
        toast.error(j.error ?? "That didn't work.");
        // Read the period again, so a refusal for a period that has just ended is not repeated on the next try.
        refresh();
        return false;
      }
      toast.success(ok);
      refresh();
      return true;
    } finally {
      postingRef.current = false;
      setBusy(false);
    }
  }

  // When each item's last adjustment was pressed, so a read after a lost answer can tell a movement since the press from
  // an earlier one (sweep 2026-12-25).
  const adjustPressedAt = useRef(new Map<string, number>());
  // After an adjustment got no answer: true when my movement with this change and this reason is in the ledger since the
  // press, false when a read that worked shows none, null when the read failed. The change, the reason, the kind and the
  // person all have to agree (sweep 2026-12-25: a lost save matched on less could take another adjustment for this one).
  const adjustLanded = async (itemId: string, values: Record<string, string>): Promise<boolean | null> => {
    const at = adjustPressedAt.current.get(itemId);
    if (at === undefined) return null;
    const read = await readMyMovements(itemId, at);
    if (!read) return null;
    const delta = Number((values.delta ?? "").trim());
    const reason = (values.reason ?? "").trim();
    return read.movements.some(
      (m) =>
        m.kind === (delta < 0 ? "write_off" : "adjustment") &&
        sameStored(m.qty, delta) &&
        (m.reason === undefined || m.reason === null || m.reason.trim() === reason) &&
        Date.parse(m.occurred_at) >= read.pressAt - PRESS_SKEW_MS,
    );
  };

  async function adjust(item: Item) {
    // The reason is required by the API schema, not merely requested here. A write-off with no reason is the
    // shape every inventory fraud takes. Both answers sit on one form, so a wrong change is caught before the reason.
    // The adjustment posts from inside the dialog, so a refusal keeps the change and the reason on screen (cross-exam
    // round 30).
    await ask({
      title: `Adjust ${item.sku}`,
      key: `adjust:${item.id}`,
      description: `Currently ${item.qty_on_hand} on hand.`,
      submitLabel: "Post adjustment",
      fields: [
        {
          name: "delta",
          label: "Change",
          hint: "-3 for stock lost, +3 for stock found.",
          inputMode: "numeric",
          validate: (s) => {
            const n = Number(s.trim());
            return s.trim() !== "" && Number.isFinite(n) && n !== 0 ? null : "Enter a number other than 0, positive or negative.";
          },
        },
        {
          name: "reason",
          label: "Why?",
          placeholder: "Damaged, miscounted, stolen, expired…",
          validate: (s) => (s.trim().length >= 3 ? null : "An adjustment needs a reason: this is the record of where the stock went."),
        },
      ],
      // No answer: the movements are read straight away, so the dialog says what they show instead of holding blind.
      submit: async (r) => {
        adjustPressedAt.current.set(item.id, Date.now());
        const out = await post({ action: "adjust", itemId: item.id, qtyDelta: Number((r.delta ?? "").trim()), reason: (r.reason ?? "").trim() }, "Adjustment posted");
        if (out !== "unsure") return out;
        const landed = await adjustLanded(item.id, r);
        if (landed) toast.success("Adjustment posted", "The server was slow to answer, but the stock movements show it.");
        return landed === true ? true : landed === false ? "absent" : "unsure";
      },
      recheck: async (r) => {
        const landed = await adjustLanded(item.id, r);
        if (landed) {
          toast.success("Adjustment posted", "The server was slow to answer, but the stock movements show it.");
          refresh();
        }
        return landed;
      },
    });
  }

  if (loadFailed) return <FinanceLoadFailed feature="Inventory" reason={loadError} />;

  const totalValue = items.reduce((s, i) => s + Number(i.qty_on_hand) * Number(i.avg_cost), 0);
  const recentShrink = shrinkage[0];

  return (
    <>
      {promptDialog}
      <TopBar title="Inventory" />
      <FinanceNav />
      <main className="mx-auto max-w-5xl px-4 py-6 space-y-6">
        {loadError && (
          <LoadFailedLine onRetry={() => load().catch(loadFailure)} className="rounded-lg border border-red-300 bg-red-50 p-4 text-sm text-red-800">
            Could not load inventory{loadErrorSuffix(loadError, "inventory")}.
          </LoadFailedLine>
        )}

        {/* Figures and empty states wait for the first load that succeeds: before it, a $0.00 total or an empty list would
            claim there is nothing (supervisor review 2026-12-24). A refresh that fails later, for any reason, keeps what was
            last loaded under the banner (refresh() below). */}
        {loaded ? (
        <>

        {/* The stated quantity disagreeing with the movement history means something wrote to the item
            directly, bypassing the locked RPCs. The movements are what actually happened. */}
        {discrepancies.length > 0 && (
          <div className="rounded-lg border border-red-300 bg-red-50 p-4 text-sm text-red-800">
            <div className="flex items-start gap-2">
              <AlertTriangle size={18} className="mt-0.5 shrink-0" />
              <div>
                <div className="font-semibold">
                  {discrepancies.length} {discrepancies.length === 1 ? "item's" : "items'"} stock level
                  disagrees with its own movement history.
                </div>
                <p className="mt-1">
                  Something changed these quantities without going through a receipt, sale or adjustment.
                  The movement history is what actually happened — trust it over the number on the shelf
                  label.
                </p>
                <ul className="mt-1 list-disc pl-4">
                  {discrepancies.map((d) => (
                    <li key={d.item_id}>
                      {d.sku}: out by {d.discrepancy}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        )}

        {/* 0181's backstop, now visible. An invoice that sold stock but never posted its cost carries a
            100% gross margin, and every profitability/break-even/unit-economics page in the product reads
            that lie while the trial balance ties out to the penny. Empty is the healthy state — this whole
            block is invisible then. Any row means the number is already wrong somewhere downstream. */}
        {missingCogs.length > 0 && (
          <div className="rounded-lg border border-red-300 bg-red-50 p-4 text-sm text-red-800">
            <div className="flex items-start gap-2">
              <AlertTriangle size={18} className="mt-0.5 shrink-0" />
              <div>
                <div className="font-semibold">
                  {missingCogs.length} {missingCogs.length === 1 ? "invoice" : "invoices"} sold stock without
                  recording what it cost.
                </div>
                <p className="mt-1">
                  These are reporting a <strong>100% gross margin</strong> on those sales — every
                  profitability and break-even figure that reads them is overstated. It usually means the
                  invoice was issued before cost-tracking was enabled, or through a path that skipped it.
                  Re-issuing or adjusting them restores the true margin.
                </p>
                <ul className="mt-1 list-disc pl-4">
                  {missingCogs.map((m) => (
                    <li key={m.invoice_id}>
                      {m.invoice_number} ({m.invoice_date}) — {m.stock_lines}{" "}
                      {m.stock_lines === 1 ? "stock line" : "stock lines"}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        )}

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="rounded-lg border border-neutral-200 p-4">
            <div className="text-xs uppercase tracking-wide text-neutral-500">Stock on hand, at cost</div>
            <div className="mt-1 text-3xl font-bold tabular-nums">{formatMoney(totalValue)}</div>
            <p className="mt-1 text-sm text-neutral-600">
              This is an <strong>asset</strong>, not an expense. It becomes an expense (cost of goods sold)
              at the moment you sell it — never before.
            </p>
          </div>

          {/* Shrinkage has its own account. Buried in COGS, theft looks like a good month of trading. */}
          <div
            className={`rounded-lg border p-4 ${
              recentShrink && Number(recentShrink.value_lost) > 0
                ? "border-amber-300 bg-amber-50"
                : "border-neutral-200"
            }`}
          >
            <div className="text-xs uppercase tracking-wide text-neutral-500">
              Stock written off this month
            </div>
            <div className="mt-1 text-3xl font-bold tabular-nums">
              {formatMoney(recentShrink?.value_lost ?? 0)}
            </div>
            <p className="mt-1 text-sm text-neutral-600">
              Kept in its <strong>own account</strong>, never inside cost of goods sold. Losses hidden among
              the costs of real sales are indistinguishable from a good month of trading.
            </p>
          </div>
        </div>

        <section className="rounded-lg border border-neutral-200 p-4">
          <div className="flex flex-wrap items-end gap-2">
            <label className="text-xs text-neutral-600">
              SKU
              <input
                value={sku}
                onChange={(e) => setSku(e.target.value)}
                placeholder="WIDGET-01"
                className="mt-1 block w-32 rounded-md border border-neutral-300 px-2 py-1.5 text-sm"
              />
            </label>
            <label className="text-xs text-neutral-600">
              Name
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Blue widget"
                className="mt-1 block w-44 rounded-md border border-neutral-300 px-2 py-1.5 text-sm"
              />
            </label>
            <button
              onClick={() => {
                if (!sku.trim() || !name.trim()) return toast.error("A SKU and a name, please.");
                const sent = { sku: sku.trim(), name: name.trim() };
                const hadSku = items.some((x) => x.sku === sent.sku);
                const clearSent = () => {
                  setAddNote(null);
                  setSku((v) => (v.trim() === sent.sku ? "" : v));
                  setName((v) => (v.trim() === sent.name ? "" : v));
                };
                setAddNote(null);
                void post({ action: "create", ...sent }, "Item added").then(async (added) => {
                  // Only an accepted add clears the form, and only boxes still holding what was sent (cross-exam round 32).
                  // No answer: the items are read again; a SKU new since the press means it was added, otherwise a line
                  // says so and Add item stays free (supervisor round 39, broken 2).
                  // A SKU already in the list before the press is never called added by it (review round 41).
                  if (added === "unsure") {
                    const read = await readItems();
                    if (!read) return setAddNote({ ...sent, read: "failed" });
                    if (hadSku) return setAddNote({ ...sent, read: "taken" });
                    const now = read.find((x) => x.sku === sent.sku);
                    if (now && now.name === sent.name) {
                      clearSent();
                      return toast.success("Item added", "The server was slow to answer, but the item is in the list.");
                    }
                    return setAddNote({ ...sent, read: now ? "other" : "absent" });
                  }
                  if (added === true) clearSent();
                });
              }}
              disabled={busy}
              className="inline-flex items-center gap-1 rounded-md bg-neutral-900 px-3 py-1.5 text-sm text-white disabled:opacity-40"
            >
              <Plus size={14} /> Add item
            </button>
            {addNoteShown && (
              <p role="status" className="basis-full text-xs text-amber-700">
                {addNote?.read === "absent"
                  ? "The server did not answer, and this item is not in the list read just now, so it was probably not added: pressing Add item sends it once more, and a SKU already added is refused, never added twice."
                  : addNote?.read === "taken"
                    ? "The server did not answer, and an item with this SKU was already in the list before you pressed, so this press could not have added another: a SKU is used once, and pressing Add item again is refused."
                    : addNote?.read === "other"
                      ? "The server did not answer, and the list read just now has an item with this SKU under another name, so it is not the one you sent: a SKU is used once, and pressing Add item again is refused."
                      : "The server did not answer, so this item may have been added, and the list could not be read again: pressing Add item sends it once more, and a SKU already added is refused, never added twice."}
              </p>
            )}
          </div>
        </section>

        <section className="overflow-x-auto rounded-lg border border-neutral-200">
          <table className="w-full text-sm">
            <thead className="bg-neutral-50 text-left text-neutral-600">
              <tr>
                <th className="px-3 py-2">Item</th>
                <th className="px-3 py-2 text-right">On hand</th>
                <th className="px-3 py-2 text-right">Avg cost</th>
                <th className="px-3 py-2 text-right">Value</th>
                <th className="px-3 py-2">Receive / sell</th>
              </tr>
            </thead>
            <tbody>
              {items.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-3 py-10 text-center text-sm text-neutral-500">
                    <Package className="mx-auto mb-2 text-neutral-400" size={20} />
                    No items yet.
                  </td>
                </tr>
              )}
              {items.map((i) => (
                <tr key={i.id} className="border-t border-neutral-100">
                  <td className="px-3 py-2">
                    <div className="font-medium">{i.sku}</div>
                    <div className="text-xs text-neutral-500">{i.name}</div>
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">{i.qty_on_hand}</td>
                  <td className="px-3 py-2 text-right tabular-nums text-neutral-600">
                    {formatMoney(i.avg_cost)}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums font-medium">
                    {formatMoney(Number(i.qty_on_hand) * Number(i.avg_cost))}
                  </td>
                  <td className="px-3 py-2">
                    <div className="flex flex-wrap items-center gap-1">
                      <input aria-label="Quantity"
                        value={qty[i.id] ?? ""}
                        onChange={(e) => {
                          setQty({ ...qty, [i.id]: e.target.value });
                        }}
                        placeholder="qty"
                        inputMode="decimal"
                        className="w-16 rounded-md border border-neutral-300 px-1.5 py-1 text-xs"
                      />
                      <input aria-label="Unit cost"
                        value={cost[i.id] ?? ""}
                        onChange={(e) => {
                          setCost({ ...cost, [i.id]: e.target.value });
                        }}
                        placeholder="unit cost"
                        inputMode="decimal"
                        className="w-20 rounded-md border border-neutral-300 px-1.5 py-1 text-xs"
                      />
                      <button
                        onClick={() => {
                          const rawQ = qty[i.id] ?? "";
                          const rawC = cost[i.id] ?? "";
                          const q = parseMoneyInput(rawQ);
                          const c = parseMoneyInput(rawC);
                          if (!Number.isFinite(q) || q <= 0) return toast.error("Enter a quantity.");
                          if (!Number.isFinite(c)) return toast.error("Enter the unit cost you paid.");
                          if (rowHeld(i.id) && rowAgain(i.id) !== "receive") return;
                          const sent: RowSent = { qty: rawQ, cost: rawC, kind: "receive", delta: q, unitCost: c, at: Date.now() };
                          void post({ action: "receive", itemId: i.id, qty: q, unitCost: c }, "Stock received").then((r) => settleRow(i.id, r, sent));
                        }}
                        disabled={busy || (rowHeld(i.id) && rowAgain(i.id) !== "receive")}
                        className="rounded-md border border-neutral-300 px-2 py-1 text-xs disabled:opacity-40"
                      >
                        {rowAgain(i.id) === "receive" ? "Receive again anyway" : "Receive"}
                      </button>
                      <button
                        onClick={() => {
                          const rawQ = qty[i.id] ?? "";
                          const q = parseMoneyInput(rawQ);
                          if (!Number.isFinite(q) || q <= 0) return toast.error("Enter a quantity.");
                          if (rowHeld(i.id) && rowAgain(i.id) !== "sell") return;
                          const sent: RowSent = { qty: rawQ, kind: "sell", delta: -q, at: Date.now() };
                          void post({ action: "sell", itemId: i.id, qty: q }, "Sale posted — COGS recorded").then((r) => settleRow(i.id, r, sent));
                        }}
                        disabled={busy || (rowHeld(i.id) && rowAgain(i.id) !== "sell")}
                        className="rounded-md bg-neutral-900 px-2 py-1 text-xs text-white disabled:opacity-40"
                      >
                        {rowAgain(i.id) === "sell" ? "Sell again anyway" : "Sell"}
                      </button>
                      <button
                        onClick={() => adjust(i)}
                        disabled={busy}
                        className="rounded-md border border-neutral-300 px-2 py-1 text-xs text-neutral-600 disabled:opacity-40"
                      >
                        Adjust
                      </button>
                    </div>
                    {rowHeld(i.id) && (() => {
                      const u = unsureRows.get(i.id)!;
                      const verb = u.kind === "receive" ? "Receive" : "Sell";
                      const noun = u.kind === "receive" ? "receipt" : "sale";
                      if (u.read === "checking") return <p role="status" className="mt-1 text-xs text-amber-700">The server did not answer. Reading the stock movements again to see whether it went in.</p>;
                      if (u.read === "failed") {
                        return (
                          <LoadFailedLine onRetry={() => settleUnsureRow(i.id, u, false)} className="mt-1 text-xs text-amber-700">
                            The server did not answer, so this may have been posted, and the stock movements could not be read again. Check in a moment: posting it again would post it twice if the first one went.
                          </LoadFailedLine>
                        );
                      }
                      return (
                        <p role="status" className="mt-1 text-xs text-amber-700">
                          {u.read === "absent"
                            ? `The server did not answer, and the stock movements read just now show no ${noun} of this quantity by you since you pressed, so it was probably not posted: pressing ${verb} again anyway sends it once more.`
                            : `The server did not answer, and the stock movements read just now show a ${noun} of this quantity by you dated just before you pressed, so they cannot show whether this one went in: check before pressing ${verb} again anyway, which posts it twice if it went.`}
                        </p>
                      );
                    })()}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <p className="text-xs text-neutral-500">
          Costs use a <strong>weighted average</strong>: each delivery re-averages the unit cost, and every
          sale is costed at that average. Selling more than you hold is <strong>refused</strong> — we will
          not post a negative stock level or invent a cost for goods that never existed.
        </p>
        </>
        ) : (
          !loadError && <p className="text-sm text-neutral-500" role="status">Loading inventory…</p>
        )}
      </main>
    </>
  );
}
