"use client";

import { useEffect, useState, useCallback, useRef } from "react";
// The as-of date starts on the company's finance day, the one the ledger dates entries by (0583).
import { useCompanyDayField } from "@/lib/finance/useCompanyDay";
import TopBar from "@/components/layout/TopBar";
import FinanceNav from "@/components/finance/FinanceNav";
import FinanceLoadFailed from "@/components/finance/FinanceLoadFailed";
import { formatMoney } from "@/lib/finance/format";
import { parseTrialBalance, tbImbalance } from "@/lib/finance/trialBalance";
import { useToast } from "@/components/ui/toast";
import { Upload, AlertTriangle, CheckCircle2 } from "lucide-react";
import { accountsFrom } from "@/lib/finance/accountsFrom";
import { sendJson, jsonNamingRefusal, readAgainShows } from "@/lib/http/fetchJson";
import { loadErrorSuffix } from "@/lib/finance/loadErrorText";
import { useLoadFailure, useRefusedLoad } from "@/lib/finance/useLoadFailure";
import LoadFailedLine from "@/components/ui/LoadFailedLine";
import { useLatestOnly, SUPERSEDED } from "@/lib/hooks/useLatestOnly";

/**
 * Opening balances — bringing the old books in.
 *
 * THE IMBALANCE IS THE HEADLINE, NOT THE ERROR.
 *
 * A trial balance exported from a real company's old system very often does not balance. The obvious UI
 * would refuse it: a red error, "debits must equal credits", fix your file and try again. That would be a
 * quiet catastrophe — the user would open the spreadsheet, force the numbers to tie, and re-upload. The
 * discrepancy, which is the single most valuable thing the import had to tell them and the only moment
 * anyone will ever be positioned to find it, would be erased by hand and never recorded.
 *
 * So this page ACCEPTS the imbalanced trial balance, shows the gap in the largest type on the screen, and
 * explains what it means in words a non-accountant can act on. The difference posts to Opening Balance
 * Equity, where it stays on the balance sheet until a human resolves it.
 *
 * The screen never says "balanced" unless it is. And it never says "unbalanced by 0.00" either — a zero
 * imbalance gets the green state, because a warning that fires when nothing is wrong is how users learn to
 * ignore warnings.
 */

type Account = { id: string; code: string; name: string };
type Period = { id: string; status: string };
type Summary = { line_count: number; total_debits: number; total_credits: number; imbalance: number };
type Batch = {
  id: string;
  as_of: string;
  source: string | null;
  status: string;
  posted_at: string | null;
  summary: Summary | null;
};

export default function OpeningBalancesPage() {
  const toast = useToast();
  // A failed load is "couldn't load", not "not set up" (2026-11-23; see FinanceLoadFailed).
  const [loadFailed, setLoadFailed] = useState(false);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [periods, setPeriods] = useState<Period[]>([]);
  const [batches, setBatches] = useState<Batch[]>([]);
  const [obe, setObe] = useState<number | null>(null);
  const [obeUnknown, setObeUnknown] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  // A load that fails after the first keeps what is on screen under the banner (useLoadFailure).
  const loadFailure = useLoadFailure(loaded, setLoadError, setLoadFailed);
  const refused = useRefusedLoad(loaded, setLoadError);
  const [busy, setBusy] = useState(false);

  const [raw, setRaw] = useState("");
  const [asOf, setAsOf] = useCompanyDayField();
  const [source, setSource] = useState("");

  // Only the newest load counts: the banner's Try again can overlap a refresh after an action, and an older answer must
  // neither set its data nor clear the banner over data that may be out of date.
  const latest = useLatestOnly();
  const load = useCallback(async () => {
    const isLatest = latest();
    try {
      const [a, p, o] = await Promise.all([
        fetch("/api/finance/accounts").then(jsonNamingRefusal),
        fetch("/api/finance/periods").then(jsonNamingRefusal),
        fetch("/api/finance/opening-balances").then(jsonNamingRefusal),
      ]);
      if (!isLatest()) return SUPERSEDED;
      // The accounts and periods lists feed the parser and the period picker: an error there would parse every line as an
      // unknown account and offer no period (review 2026-12-14).
      if (o.error || a.error || p.error) {
        refused(o.error || a.error || p.error);
        return;
      }
      setLoadError(null);
      setLoaded(true);
      setAccounts(accountsFrom(a));
      setPeriods((p.periods ?? []).filter((x: Period) => x.status === "open"));
      setBatches(o.batches ?? []);
      setObe(o.imbalance ?? null);
      setObeUnknown(Boolean(o.imbalanceUnknown));
    } catch (e) {
      // A failure of a read a newer one has replaced is not this page's state.
      if (isLatest()) throw e;
      return SUPERSEDED;
    }
  }, [refused, latest]);

  useEffect(() => {
    load().catch(loadFailure);
  }, [load, loadFailure]);

  const parsed = parseTrialBalance(raw, accounts);
  const debits = parsed.lines.reduce((s, l) => s + l.debit, 0);
  const credits = parsed.lines.reduce((s, l) => s + l.credit, 0);
  const imbalance = tbImbalance(parsed.lines);
  const openPeriod = periods[0];

  // A trial balance whose staging got no answer and is not in the batches read again: while the balances, date and
  // source are the ones sent, Stage turns into "Stage again anyway" when the batches were read and do not show it, and
  // waits with Try again when they could not be read (supervisor round 39, broken 2). A ref latch stops a double click.
  // `reread`: whether that read worked; `before`: matching batches before the press.
  type SentStage = { raw: string; asOf: string; source: string; lineCount: number };
  const [stageHeld, setStageHeld] = useState<(SentStage & { reread: boolean; before: number }) | null>(null);
  const stageIsHeld = stageHeld !== null && raw === stageHeld.raw && asOf === stageHeld.asOf && source === stageHeld.source;
  const stagingRef = useRef(false);
  const sameStageAs = (sent: SentStage) => (list: Batch[]) =>
    list.filter((b) => b.as_of === sent.asOf && (b.source ?? "") === sent.source.trim() && b.summary?.line_count === sent.lineCount).length;
  // Only a box still holding the balances sent is cleared: lines typed while it staged stay.
  const clearSentStage = (sent: SentStage) => { setStageHeld(null); setRaw((r) => (r === sent.raw ? "" : r)); };
  // After no answer, and from Try again: a new matching batch in the batches read again means it was staged.
  async function settleStage(sent: SentStage, before: number): Promise<boolean> {
    const landed = await readAgainShows("/api/finance/opening-balances", (r) => sameStageAs(sent)(r.batches ?? []) > before);
    void load().catch(loadFailure);
    if (landed) {
      clearSentStage(sent);
      toast.success("Trial balance staged", "The server was slow to answer, but the batch is below. Review it, then post it to the ledger.");
      return true;
    }
    setStageHeld({ raw: sent.raw, asOf: sent.asOf, source: sent.source, lineCount: sent.lineCount, reread: landed === false, before });
    return false;
  }
  async function stage() {
    if ((stageIsHeld && !stageHeld?.reread) || stagingRef.current) return;
    if (parsed.lines.length === 0) return toast.error("Nothing to import — paste a trial balance first.");
    if (parsed.bad.length > 0) {
      // We do NOT import a partial trial balance. An import missing an account still looks complete, and
      // its imbalance would be blamed on the old system rather than on us dropping a row.
      return toast.error(
        `${parsed.bad.length} row(s) could not be read`,
        "We won't import a partial trial balance — the missing accounts would look like the old system's error, not ours. Fix or remove them first.",
      );
    }
    const sent: SentStage = { raw, asOf, source, lineCount: parsed.lines.length };
    const before = sameStageAs(sent)(batches);
    const clearSent = () => clearSentStage(sent);
    stagingRef.current = true;
    setBusy(true);
    try {
      const res = await sendJson("/api/finance/opening-balances", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "stage",
          asOf: sent.asOf,
          source: sent.source.trim() || undefined,
          lines: parsed.lines.map((l) => ({ accountId: l.accountId, debit: l.debit, credit: l.credit })),
        }),
      });
      const j = res.j;
      if (res.unknown) {
        if (await settleStage(sent, before)) return;
        return toast.error(j.error ?? "Could not stage the import.");
      }
      if (!res.ok) return toast.error(j.error ?? "Could not stage the import.");
      clearSent();
      toast.success("Trial balance staged", "Review it below, then post it to the ledger.");
      void load().catch(loadFailure);
    } finally {
      stagingRef.current = false;
      setBusy(false);
    }
  }

  async function post(id: string) {
    if (!openPeriod) return toast.error("No open period", "Opening balances need an open period to post into — open or create one in Finance → Periods first.");
    setBusy(true);
    try {
      const res = await sendJson("/api/finance/opening-balances", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "post", batchId: id, periodId: openPeriod.id }),
      });
      const j = res.j;
      if (!res.ok) { if (res.unknown) void load().catch(loadFailure); return toast.error(j.error ?? "Could not post opening balances."); }
      toast.success("Opening balances posted", "Your books now start where the old ones ended.");
      void load().catch(loadFailure);
    } finally {
      setBusy(false);
    }
  }

  if (loadFailed) return <FinanceLoadFailed feature="Opening balances" reason={loadError} />;

  return (
    <>
      <TopBar title="Opening balances" />
      <FinanceNav />
      <main className="mx-auto max-w-5xl px-4 py-6 space-y-6">
        {loadError && (
          <LoadFailedLine onRetry={() => load().catch(loadFailure)} className="rounded-lg border border-red-300 bg-red-50 p-4 text-sm text-red-800">
            Could not load opening balances{loadErrorSuffix(loadError, "opening balances")}.
          </LoadFailedLine>
        )}

        {/* Figures and empty states wait for the first load that succeeds: before it, a $0.00 total or an empty list would
            claim there is nothing (supervisor review 2026-12-24). A later refresh that fails or is refused keeps what was last
            loaded under the banner, which says it may be out of date (useLoadFailure, useRefusedLoad); only a FIRST load
            that fails shows the full could-not-load panel. */}
        {loaded ? (
        <>

        {/* An unresolved OBE balance is the most important thing on this page, so it sits at the top and
            stays there until someone clears it. "Unknown" is never rendered as "clear". */}
        {obeUnknown && (
          // Try again reads the page again, as the banner does (supervisor round 7, 2026-12-24).
          <LoadFailedLine onRetry={() => load().catch(loadFailure)} className="rounded-lg border border-neutral-300 bg-neutral-50 p-3 text-sm text-neutral-700">
            We couldn&apos;t check whether an opening difference is outstanding. That is not the same as
            there being none.
          </LoadFailedLine>
        )}
        {!obeUnknown && obe != null && Math.abs(obe) > 0.005 && (
          <div className="rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
            <div className="flex items-start gap-2">
              <AlertTriangle size={18} className="mt-0.5 shrink-0" />
              <div>
                <div className="font-semibold">
                  Your old books were out by {formatMoney(Math.abs(obe))}.
                </div>
                <p className="mt-1">
                  That difference is sitting in <strong>Opening Balance Equity</strong> on your balance
                  sheet. We did <strong>not</strong> hide it inside another account — if we had, your books
                  would look perfect and be wrong. It stays there until someone finds what it was: usually a
                  missing account, a rounding difference, or a half-migrated subledger. Post a journal entry
                  clearing it once you know.
                </p>
              </div>
            </div>
          </div>
        )}

        <section className="rounded-lg border border-neutral-200 p-4">
          <h2 className="flex items-center gap-2 text-lg font-semibold">
            <Upload size={18} /> Bring in your old books
          </h2>
          <p className="mt-1 text-sm text-neutral-600">
            Paste your trial balance from your old system — one line per account:{" "}
            <code className="rounded bg-neutral-100 px-1 py-0.5 text-xs">account code, debit, credit</code>.
            Balances are as at the close of the date you choose; trading from the next day onwards is
            recorded here.
          </p>

          <div className="mt-3 flex flex-wrap items-end gap-2">
            <label className="text-xs text-neutral-600">
              Balances as at
              <input type="date" value={asOf} onChange={(e) => setAsOf(e.target.value)}
                className="mt-1 block rounded-md border border-neutral-300 px-2 py-1.5 text-sm" />
            </label>
            <label className="text-xs text-neutral-600">
              Where from
              <input value={source} onChange={(e) => setSource(e.target.value)} placeholder="Xero export"
                className="mt-1 block w-40 rounded-md border border-neutral-300 px-2 py-1.5 text-sm" />
            </label>
          </div>

          <textarea aria-label="Opening balances, one account per line: code, debit, credit"
            value={raw}
            onChange={(e) => setRaw(e.target.value)}
            rows={8}
            placeholder={"1000, 10000.00, 0\n2000, 0, 3000.00\n3100, 0, 6500.00"}
            className="mt-3 w-full rounded-md border border-neutral-300 p-2 font-mono text-xs"
          />

          {/* THE PREVIEW. The user must see the imbalance BEFORE committing — after posting, the moment to
              catch it has passed. */}
          {parsed.lines.length > 0 && (
            <div className="mt-3 rounded-lg border border-neutral-200 p-3">
              <div className="flex flex-wrap gap-6 text-sm">
                <div>
                  <div className="text-xs uppercase tracking-wide text-neutral-500">Debits</div>
                  <div className="tabular-nums">{formatMoney(debits)}</div>
                </div>
                <div>
                  <div className="text-xs uppercase tracking-wide text-neutral-500">Credits</div>
                  <div className="tabular-nums">{formatMoney(credits)}</div>
                </div>
                <div>
                  <div className="text-xs uppercase tracking-wide text-neutral-500">Accounts</div>
                  <div className="tabular-nums">{parsed.lines.length}</div>
                </div>
              </div>

              {Math.abs(imbalance) < 0.005 ? (
                <div className="mt-3 flex items-center gap-2 text-sm text-emerald-800">
                  <CheckCircle2 size={16} /> Your trial balance balances. Nothing will go to Opening Balance
                  Equity.
                </div>
              ) : (
                <div className="mt-3 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
                  <div className="font-semibold">
                    This trial balance is out by {formatMoney(Math.abs(imbalance))}.
                  </div>
                  <p className="mt-1">
                    You can still import it — that&apos;s normal, and the gap is worth knowing about. It will
                    be posted to <strong>Opening Balance Equity</strong> so it stays visible on your balance
                    sheet rather than being quietly absorbed into another account.{" "}
                    <strong>We will not make it balance for you</strong>: books that were forced to tie would
                    look right and be wrong.
                  </p>
                </div>
              )}
            </div>
          )}

          {/* Unreadable rows are NAMED. A silent skip yields an import that looks complete and isn't. */}
          {parsed.bad.length > 0 && (
            <div className="mt-3 rounded-md border border-red-300 bg-red-50 p-3 text-xs text-red-800">
              <div className="font-semibold">
                {parsed.bad.length} row(s) couldn&apos;t be read and were <strong>not</strong> imported:
              </div>
              <ul className="mt-1 list-disc pl-4 font-mono">
                {parsed.bad.slice(0, 5).map((r, i) => (
                  <li key={i}>{r}</li>
                ))}
              </ul>
              <p className="mt-1 font-sans">
                Usually an account code that doesn&apos;t exist in your chart of accounts yet. Add it first —
                we won&apos;t invent it, and we won&apos;t import a trial balance with a hole in it.
              </p>
            </div>
          )}

          <button
            onClick={stage}
            disabled={busy || (stageIsHeld && !stageHeld?.reread) || parsed.lines.length === 0}
            className="mt-3 rounded-md bg-neutral-900 px-3 py-1.5 text-sm text-white disabled:opacity-40"
          >
            {busy ? "…" : stageIsHeld && stageHeld?.reread ? "Stage again anyway" : "Stage for review"}
          </button>
          {stageIsHeld && stageHeld && (stageHeld.reread ? (
            <p role="status" className="mt-2 text-xs text-amber-700">
              The server did not answer, and this trial balance is not in the batches read just now, so it was probably not staged: pressing Stage again anyway sends it once more.
            </p>
          ) : (
            <LoadFailedLine onRetry={() => settleStage(stageHeld, stageHeld.before)} className="mt-2 text-xs text-amber-700">
              The server did not answer, so this trial balance may have been staged, and the batches could not be read again. Check in a moment: staging it again would stage it twice if the first one went.
            </LoadFailedLine>
          ))}
        </section>

        <section className="overflow-x-auto rounded-lg border border-neutral-200">
          <table className="w-full text-sm">
            <thead className="bg-neutral-50 text-left text-neutral-600">
              <tr>
                <th className="px-3 py-2">As at</th>
                <th className="px-3 py-2">Source</th>
                <th className="px-3 py-2 text-right">Accounts</th>
                <th className="px-3 py-2 text-right">Out by</th>
                <th className="px-3 py-2">Status</th>
                <th className="px-3 py-2"></th>
              </tr>
            </thead>
            <tbody>
              {batches.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-3 py-10 text-center text-sm text-neutral-500">
                    No opening balances imported. If this company traded before using us, its books don&apos;t
                    start at zero — bring them in above.
                  </td>
                </tr>
              )}
              {batches.map((b) => {
                const imb = b.summary?.imbalance ?? 0;
                return (
                  <tr key={b.id} className="border-t border-neutral-100">
                    <td className="px-3 py-2 tabular-nums">{b.as_of}</td>
                    <td className="px-3 py-2 text-neutral-600">{b.source ?? "—"}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{b.summary?.line_count ?? 0}</td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      {Math.abs(Number(imb)) < 0.005 ? (
                        <span className="text-muted">—</span>
                      ) : (
                        <span className="text-amber-700">{formatMoney(Math.abs(Number(imb)))}</span>
                      )}
                    </td>
                    <td className="px-3 py-2">
                      <span
                        className={`rounded-full px-2 py-0.5 text-xs ${
                          b.status === "posted"
                            ? "bg-emerald-100 text-emerald-800"
                            : "bg-amber-100 text-amber-900"
                        }`}
                      >
                        {b.status}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-right">
                      {b.status === "draft" && (
                        <button
                          onClick={() => post(b.id)}
                          disabled={busy || !openPeriod}
                          className="rounded-md bg-neutral-900 px-2.5 py-1 text-xs text-white disabled:opacity-40"
                        >
                          Post to ledger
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
          !loadError && <p className="text-sm text-neutral-500" role="status">Loading opening balances…</p>
        )}
      </main>
    </>
  );
}
