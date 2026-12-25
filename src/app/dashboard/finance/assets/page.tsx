"use client";

import { useEffect, useState, useCallback } from "react";
import TopBar from "@/components/layout/TopBar";
import FinanceNav from "@/components/finance/FinanceNav";
import FinanceLoadFailed from "@/components/finance/FinanceLoadFailed";
import { formatMoney, parseMoneyInput } from "@/lib/finance/format";
import { useToast } from "@/components/ui/toast";
import { usePromptDialog } from "@/components/ui/usePromptDialog";
import { Boxes, Plus } from "lucide-react";
import { accountsFrom } from "@/lib/finance/accountsFrom";
import { sendJson, jsonNamingRefusal, readAgainShows, UNSURE_TITLE } from "@/lib/http/fetchJson";
import { useBusyLatch } from "@/lib/hooks/useSubmitLatch";
import { loadErrorSuffix } from "@/lib/finance/loadErrorText";
import { useLoadFailure, useRefusedLoad } from "@/lib/finance/useLoadFailure";
import LoadFailedLine from "@/components/ui/LoadFailedLine";
import { useLatestOnly, SUPERSEDED } from "@/lib/hooks/useLatestOnly";

/**
 * Fixed asset register (0166).
 *
 * THE COLUMN THAT PREVENTS THE BUG IS "LIFE LEFT", NOT "BOOK VALUE".
 *
 * Net book value alone hides the state that actually matters. An asset showing NBV 1,000 might be fully
 * depreciated (it has reached salvage and MUST stop) or have years to run. Those are indistinguishable
 * from NBV — and the difference decides whether the next depreciation run is correct or quietly produces
 * a false asset valuation on the balance sheet.
 *
 * So the register shows remaining depreciable base, and an asset that has reached salvage says so in
 * words — "fully depreciated" — rather than presenting a Depreciate button that will simply throw. The
 * point of a control surface is to make the wrong action unavailable, not to let the database catch it.
 */

type Asset = {
  id: string;
  name: string;
  acquired_date: string;
  cost: number;
  salvage_value: number;
  useful_life_months: number;
  status: string;
  disposed_date: string | null;
  accumulated_depreciation: number;
  net_book_value: number;
  remaining_depreciable: number;
};
type Account = { id: string; code: string; name: string; type: string };
type Period = { id: string; name?: string; start_date: string; status: string };

export default function AssetsPage() {
  // A create runs once: a double-click no longer makes two (2026-12-15).
  const latch = useBusyLatch();
  const toast = useToast();
  const [ask, promptDialog] = usePromptDialog();
  // A failed load is "couldn't load", not "not set up" (2026-11-23; see FinanceLoadFailed).
  const [loadFailed, setLoadFailed] = useState(false);
  const [assets, setAssets] = useState<Asset[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [periods, setPeriods] = useState<Period[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  // A load that fails after the first keeps what is on screen under the banner (useLoadFailure).
  const loadFailure = useLoadFailure(loaded, setLoadError, setLoadFailed);
  const refused = useRefusedLoad(loaded, setLoadError);
  const [busy, setBusy] = useState<string | null>(null);

  const [name, setName] = useState("");
  const [acct, setAcct] = useState("");
  const [cost, setCost] = useState("");
  const [salvage, setSalvage] = useState("");
  const [life, setLife] = useState("");
  // An asset whose register got no answer and is not in the register read again: while the boxes hold what was sent,
  // Register turns into "Register again anyway" when the register was read and does not show it, and waits with Try
  // again when it could not be read (supervisor round 39, broken 2). `read`: whether that read worked; `before`: matching
  // assets before the press.
  type SentAsset = { name: string; acct: string; cost: string; salvage: string; life: string };
  const [held, setHeld] = useState<{ sent: SentAsset; read: boolean; before: number } | null>(null);
  const isHeld =
    held !== null &&
    held.sent.name === name.trim() &&
    held.sent.acct === acct &&
    held.sent.cost === cost &&
    held.sent.salvage === salvage &&
    held.sent.life === life;

  // Only the newest load counts: the banner's Try again can overlap a refresh after an action, and an older answer must
  // neither set its data nor clear the banner over data that may be out of date.
  const latest = useLatestOnly();
  const load = useCallback(async () => {
    const isLatest = latest();
    try {
      const [a, ac, pe] = await Promise.all([
        fetch("/api/finance/assets").then(jsonNamingRefusal),
        fetch("/api/finance/accounts").then(jsonNamingRefusal),
        fetch("/api/finance/periods").then(jsonNamingRefusal),
      ]);
      if (!isLatest()) return SUPERSEDED;
      // "No assets" and "we could not read your assets" are different claims — only one means the company
      // owns nothing.
      // A failed periods read would show the "No open period" banner — a false instruction to go open one
      // (review 2026-12-14). It is a load failure.
      if (a.error || pe.error || !Array.isArray(pe.periods)) {
        refused(a.error || pe.error || "Couldn't load the accounting periods.");
        return;
      }
      setLoadError(null);
      setAssets(a.assets ?? []);
      setAccounts(accountsFrom(ac));
      setPeriods(pe.periods.filter((p: Period) => p.status === "open"));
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

  const openPeriod = periods[0];

  // An asset counts as this one when its name and cost are the ones sent.
  const sameAssetAs = (sent: SentAsset) => {
    const sc = parseMoneyInput(sent.cost);
    return (x: Asset) => x.name.trim() === sent.name && Math.abs(Number(x.cost) - sc) < 0.005;
  };
  // Only boxes still holding what was sent are cleared: words typed while it saved stay (sweep 2026-12-25).
  const clearSentAsset = (sent: SentAsset) => {
    setHeld(null);
    setName((v) => (v.trim() === sent.name ? "" : v));
    setCost((v) => (v === sent.cost ? "" : v));
    setSalvage((v) => (v === sent.salvage ? "" : v));
    setLife((v) => (v === sent.life ? "" : v));
  };
  // After no answer, and from Try again: a new matching asset in the register read again means it was registered.
  async function settleAsset(sent: SentAsset, before: number): Promise<boolean> {
    const landed = await readAgainShows("/api/finance/assets", (b) => ((b.assets ?? []) as Asset[]).filter(sameAssetAs(sent)).length > before);
    void load().catch(loadFailure);
    if (landed) {
      clearSentAsset(sent);
      toast.success("Asset registered", "The server was slow to answer, but the asset is in the register.");
      return true;
    }
    setHeld({ sent, read: landed === false, before });
    return false;
  }

  async function register() {
    const c = parseMoneyInput(cost);
    const s = salvage.trim() ? parseMoneyInput(salvage) : 0;
    const l = Number(life);
    if (!name.trim() || !acct) return toast.error("Name the asset and pick its GL account.");
    if (!Number.isFinite(c) || c <= 0) return toast.error("Enter the cost.");
    if (!Number.isFinite(l) || l <= 0) return toast.error("Enter the useful life in months.");
    if (Number.isFinite(s) && s >= c) {
      // Mirrors the DB CHECK. Salvage >= cost means a negative depreciable base — the asset would either
      // depreciate backwards or never at all, and nobody means to create that.
      return toast.error("Salvage must be less than cost", "You cannot depreciate below scrap value.");
    }

    if (isHeld && !held?.read) return;
    const sent: SentAsset = { name: name.trim(), acct, cost, salvage, life };
    const before = assets.filter(sameAssetAs(sent)).length;
    const clearSent = () => clearSentAsset(sent);
    const res = await sendJson("/api/finance/assets", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "register",
        name: name.trim(),
        assetAccountId: acct,
        cost: c,
        salvageValue: Number.isFinite(s) ? s : 0,
        usefulLifeMonths: l,
      }),
    });
    const j = res.j;
    if (res.unknown) {
      if (await settleAsset(sent, before)) return;
      return toast.error(UNSURE_TITLE, j.error ?? "The server did not answer, so this asset may have been registered.");
    }
    if (!res.ok) return toast.error(j.error ?? "Could not register the asset.");
    clearSent();
    toast.success("Asset registered");
    void load().catch(loadFailure);
  }

  // After a dispose got no answer: whether the register read again shows the asset disposed (null when the read failed).
  const disposedNow = (id: string) =>
    readAgainShows("/api/finance/assets", (j) => (Array.isArray(j?.assets) ? (j.assets as Asset[]) : []).some((x) => x.id === id && x.status === "disposed"));

  // true when posted, false when refused, "unsure" when there was no answer (it may be posted).
  async function act(id: string, action: "depreciate" | "dispose", proceeds?: number): Promise<boolean | "unsure"> {
    if (!openPeriod) {
      toast.error("No open period", "Depreciation and disposal post to the ledger, so they need one — open or create a period in Finance → Periods, then try again.");
      return false;
    }
    setBusy(id);
    try {
      const res = await sendJson("/api/finance/assets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          assetId: id,
          periodId: openPeriod.id,
          ...(action === "dispose" ? { proceeds: proceeds ?? 0 } : {}),
        }),
      });
      const j = res.j;
      if (!res.ok) {
        if (res.unknown) void load().catch(loadFailure);
        // The database's message is the useful one — "fully depreciated" tells the user the asset's life
        // is over, which is a fact. Replacing it with generic wording would read as a bug.
        toast.error(j.error ?? "Could not complete that.");
        return res.unknown ? "unsure" : false;
      }
      toast.success(
        action === "depreciate" ? "Depreciation posted" : "Asset disposed",
        action === "depreciate"
          ? "Dr Depreciation Expense / Cr Accumulated Depreciation. Running it again for the same month posts nothing."
          : "Cost and accumulated depreciation removed; gain or loss booked.",
      );
      void load().catch(loadFailure);
      return true;
    } finally {
      setBusy(null);
    }
  }

  if (loadFailed) return <FinanceLoadFailed feature="Fixed assets" reason={loadError} />;

  const assetAccounts = accounts.filter((a) => a.type === "asset");

  return (
    <>
      {promptDialog}
      <TopBar title="Fixed assets" />
      <FinanceNav />
      <main className="mx-auto max-w-6xl px-4 py-6 space-y-6">
        {loadError && (
          <LoadFailedLine onRetry={() => load().catch(loadFailure)} className="rounded-lg border border-red-300 bg-red-50 p-4 text-sm text-red-800">
            Could not load the asset register{loadErrorSuffix(loadError, "the asset register")}. This is <strong>not</strong> the same as owning
            nothing.
          </LoadFailedLine>
        )}

        {!openPeriod && assets.length > 0 && (
          <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
            No open period. Depreciation and disposal post to the ledger, so they need one — a closed month
            cannot be reached back into.
          </div>
        )}

        <section className="flex flex-wrap items-end gap-2">
          <label className="text-xs text-neutral-600">
            Asset
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Delivery van"
              className="mt-1 block w-40 rounded-md border border-neutral-300 px-2 py-1.5 text-sm" />
          </label>
          <label className="text-xs text-neutral-600">
            GL account
            <select value={acct} onChange={(e) => setAcct(e.target.value)}
              className="mt-1 block w-44 rounded-md border border-neutral-300 px-2 py-1.5 text-sm">
              <option value="">Pick an asset account…</option>
              {assetAccounts.map((a) => (
                <option key={a.id} value={a.id}>{a.code} · {a.name}</option>
              ))}
            </select>
          </label>
          <label className="text-xs text-neutral-600">
            Cost
            <input value={cost} onChange={(e) => setCost(e.target.value)} inputMode="decimal" placeholder="10000.00"
              className="mt-1 block w-28 rounded-md border border-neutral-300 px-2 py-1.5 text-sm" />
          </label>
          <label className="text-xs text-neutral-600">
            Salvage
            <input value={salvage} onChange={(e) => setSalvage(e.target.value)} inputMode="decimal" placeholder="1000.00"
              className="mt-1 block w-24 rounded-md border border-neutral-300 px-2 py-1.5 text-sm" />
          </label>
          <label className="text-xs text-neutral-600">
            Life (months)
            <input value={life} onChange={(e) => setLife(e.target.value)} inputMode="numeric" placeholder="60"
              className="mt-1 block w-24 rounded-md border border-neutral-300 px-2 py-1.5 text-sm" />
          </label>
          <button onClick={() => void latch.run(register)} disabled={latch.busy || (isHeld && !held?.read)}
            className="inline-flex items-center gap-1 rounded-md bg-neutral-900 px-3 py-1.5 text-sm text-white disabled:opacity-50">
            <Plus size={14} /> {isHeld && held?.read ? "Register again anyway" : "Register"}
          </button>
          {isHeld && held && (held.read ? (
            <p role="status" className="basis-full text-xs text-amber-700">
              The server did not answer, and this asset is not in the register read just now, so it was probably not registered: pressing Register again anyway sends it once more.
            </p>
          ) : (
            <LoadFailedLine onRetry={() => settleAsset(held.sent, held.before)} className="basis-full text-xs text-amber-700">
              The server did not answer, so this asset may have been registered, and the register could not be read again. Check in a moment: registering it again would file it twice if the first one went.
            </LoadFailedLine>
          ))}
        </section>

        <section className="overflow-x-auto rounded-lg border border-neutral-200">
          <table className="w-full text-sm">
            <thead className="bg-neutral-50 text-left text-neutral-600">
              <tr>
                <th className="px-3 py-2">Asset</th>
                <th className="px-3 py-2 text-right">Cost</th>
                <th className="px-3 py-2 text-right">Depreciated</th>
                <th className="px-3 py-2 text-right">Book value</th>
                <th className="px-3 py-2">Life left</th>
                <th className="px-3 py-2"></th>
              </tr>
            </thead>
            <tbody>
              {loaded && assets.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-3 py-10 text-center text-neutral-500">
                    <Boxes className="mx-auto mb-2 text-neutral-400" size={20} />
                    No assets registered. Equipment you own loses value over time — recording it here posts
                    that loss to the ledger each month instead of leaving the books overstated.
                  </td>
                </tr>
              )}
              {assets.map((a) => {
                const done = Number(a.remaining_depreciable) <= 0;
                const disposed = a.status === "disposed";
                return (
                  <tr key={a.id} className="border-t border-neutral-100">
                    <td className="px-3 py-2">
                      <div className="font-medium">{a.name}</div>
                      <div className="text-xs text-neutral-500">
                        {a.acquired_date} · {a.useful_life_months} months
                      </div>
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">{formatMoney(a.cost)}</td>
                    <td className="px-3 py-2 text-right tabular-nums text-neutral-600">
                      {formatMoney(a.accumulated_depreciation)}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums font-medium">
                      {formatMoney(a.net_book_value)}
                    </td>
                    <td className="px-3 py-2 text-xs">
                      {disposed ? (
                        <span className="text-neutral-500">Disposed {a.disposed_date ?? ""}</span>
                      ) : done ? (
                        // Say it, don't just disable a button. The asset has reached salvage; depreciating
                        // further would claim it is worth less than scrap.
                        <span className="text-neutral-600">
                          Fully depreciated — it has reached its {formatMoney(a.salvage_value)} salvage value
                          and stops here.
                        </span>
                      ) : (
                        <span className="text-neutral-600">
                          {formatMoney(a.remaining_depreciable)} still to depreciate
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2 text-right">
                      {!disposed && (
                        <div className="flex items-center justify-end gap-1">
                          {/* The wrong action is made unavailable, rather than left for the database to
                              reject. A Depreciate button on a fully-depreciated asset is a button that
                              exists only to throw. */}
                          {!done && (
                            <button
                              onClick={() => act(a.id, "depreciate")}
                              disabled={busy === a.id || !openPeriod}
                              className="rounded-md bg-neutral-900 px-2.5 py-1 text-xs text-white disabled:opacity-40"
                            >
                              {busy === a.id ? "…" : "Depreciate"}
                            </button>
                          )}
                          <button
                            onClick={async () => {
                              // Posted from inside the dialog, so a refusal keeps the proceeds typed (cross-exam round 30).
                              await ask({
                                title: `Dispose ${a.name}`,
                                key: `dispose:${a.id}`,
                                submitLabel: "Dispose",
                                fields: [
                                  {
                                    name: "proceeds",
                                    label: "Proceeds received",
                                    hint: "Enter 0 if it was scrapped.",
                                    defaultValue: "0",
                                    inputMode: "decimal",
                                    validate: (s) => {
                                      const v = parseMoneyInput(s);
                                      return Number.isFinite(v) && v >= 0 ? null : "Enter an amount of 0 or more.";
                                    },
                                  },
                                ],
                                // No answer: the register is read straight away, and Try again reads it again, so the
                                // way on is a read, never changing the amount (sweep 2026-12-25). A second dispose is
                                // refused by the ledger ("already disposed"), so "again anyway" cannot dispose it twice.
                                submit: async (r) => {
                                  const out = await act(a.id, "dispose", parseMoneyInput(r.proceeds ?? "0"));
                                  if (out !== "unsure") return out;
                                  const landed = await disposedNow(a.id);
                                  if (landed) toast.success("Asset disposed", "The server was slow to answer, but the register shows it disposed.");
                                  return landed === true ? true : landed === false ? "absent" : "unsure";
                                },
                                recheck: async () => {
                                  const landed = await disposedNow(a.id);
                                  if (landed) {
                                    toast.success("Asset disposed", "The server was slow to answer, but the register shows it disposed.");
                                    void load().catch(loadFailure);
                                  }
                                  return landed;
                                },
                              });
                            }}
                            disabled={busy === a.id || !openPeriod}
                            className="rounded-md border border-neutral-300 px-2.5 py-1 text-xs disabled:opacity-40"
                          >
                            Dispose
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>

        <p className="text-xs text-neutral-500">
          Depreciating posts <strong>Dr Depreciation Expense / Cr Accumulated Depreciation</strong> for one
          month. Running it twice for the same month posts nothing the second time — so a retried job can
          never double-charge you.
        </p>
      </main>
    </>
  );
}
