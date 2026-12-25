"use client";

import { useEffect, useState, useCallback, useRef } from "react";
import TopBar from "@/components/layout/TopBar";
import FinanceNav from "@/components/finance/FinanceNav";
import FinanceLoadFailed from "@/components/finance/FinanceLoadFailed";
import { formatMoney } from "@/lib/finance/format";
import { useToast } from "@/components/ui/toast";
import { HardHat, AlertTriangle, Download } from "lucide-react";
import { toCsv } from "@/lib/export/toCsv";
import { sendJson, UNSURE_TITLE } from "@/lib/http/fetchJson";
import { namingSignedOut } from "@/lib/http/signedOut";
import { useLatestOnly, SUPERSEDED } from "@/lib/hooks/useLatestOnly";
import { loadErrorSuffix } from "@/lib/finance/loadErrorText";
import { useLoadFailure, useRefusedLoad } from "@/lib/finance/useLoadFailure";
import LoadFailedLine from "@/components/ui/LoadFailedLine";

/**
 * Contractors / 1099.
 *
 * THE BLOCKERS COME FIRST, IN JANUARY OF THE YEAR THEY MATTER — NOT WHEN THE DEADLINE ARRIVES.
 *
 * The way this goes wrong in real companies is not a wrong total. It is a contractor who was paid $18,000
 * and whose taxpayer ID nobody ever collected. That fact is discoverable in March. It gets DISCOVERED in
 * late January, when the contractor has moved on, isn't answering, and the filing deadline is days away.
 *
 * So this page leads with what would stop the filing, not with the numbers. The numbers are the easy part;
 * they are already correct, computed from cash actually paid. The missing taxpayer ID is the thing that
 * ruins someone's week, and it is the thing this page is designed to surface early.
 *
 * The screen also shows contractors BELOW the reporting threshold, greyed but present. A worksheet that
 * hid them would give a filer no way to notice a contractor they paid is missing from the list.
 */

type Row = {
  vendor_id: string;
  vendor_name: string;
  tax_id: string | null;
  tax_classification: string | null;
  payment_count: number;
  total_paid: number;
  meets_threshold: boolean;
  missing_tax_id: boolean;
};
type Blocker = { vendor_id: string; vendor_name: string; total_paid: number; problem: string };
type Vendor = { id: string; name: string; is_1099: boolean; tax_id: string | null };

export default function ContractorsPage() {
  const toast = useToast();
  // A failed load is "couldn't load", not "not set up" (2026-11-23; see FinanceLoadFailed).
  const [loadFailed, setLoadFailed] = useState(false);
  // The year is the server's answer (the company's filing year, 2026-12-24). It starts empty rather than on the browser
  // clock: the page is first drawn on the server, and the two years differ on the morning of January 1 in some zones.
  const [year, setYear] = useState<number | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [blockers, setBlockers] = useState<Blocker[] | null>([]);
  const [blockersUnknown, setBlockersUnknown] = useState(false);
  const [vendors, setVendors] = useState<Vendor[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  // A load that fails after the first keeps what is on screen under the banner (useLoadFailure).
  const loadFailure = useLoadFailure(loaded, setLoadError, setLoadFailed);
  const refused = useRefusedLoad(loaded, setLoadError);
  // The Tax year box keeps its own text (audit 2026-12-15). It used to be bound to `year`, which only changed when
  // the server answered, so each keystroke asked for a partial year ("2", "20"), got "Invalid year." and the box
  // snapped back. Typing a year was impossible. Now a read starts only for a whole year the API accepts
  // (2000 to 2100, as in the route), and only the newest answer is shown.
  const [yearText, setYearText] = useState<string>("");
  const yearLabel = year ?? "the tax year";
  const begin = useLatestOnly();
  // The year whose rows are on screen. A year switch that fails or is refused puts the box back to it, so the box never
  // reads 2024 over 2025's figures (supervisor and cross-examination 2026-12-24).
  const shownYear = useRef<number | null>(null);
  const backToShownYear = useCallback(() => {
    setYearText(shownYear.current === null ? "" : String(shownYear.current));
  }, []);

  const load = useCallback(async (y?: number) => {
    const isLatest = begin();
    let res: Response;
    let j: Awaited<ReturnType<Response["json"]>>;
    try {
      res = await fetch(`/api/finance/contractors${y ? `?year=${y}` : ""}`);
      j = namingSignedOut(res.status, await res.json());
    } catch (e) {
      // A read the clerk has already moved past says nothing about the year now on screen (supervisor review 2026-12-24).
      if (!isLatest()) return SUPERSEDED;
      throw e;
    }
    if (!isLatest()) return SUPERSEDED;
    if (!res.ok || j.error) {
      if (y !== undefined) backToShownYear();
      refused(j.error ?? "Could not load.");
      return;
    }
    setLoadError(null);
    setLoaded(true);
    // Demo mode answers without a year: the box stays empty rather than reading "undefined".
    const answered = typeof j.year === "number" ? j.year : null;
    setYear(answered);
    shownYear.current = answered;
    if (y === undefined) setYearText(answered === null ? "" : String(answered));
    setRows(j.rows ?? []);
    setBlockers(j.blockers);
    setBlockersUnknown(Boolean(j.blockersUnknown));
    setVendors(j.vendors ?? []);
  }, [begin, refused, backToShownYear]);

  function pickYear(text: string) {
    setYearText(text);
    const y = Number(text);
    if (!/^\d{4}$/.test(text) || y < 2000 || y > 2100) return;
    load(y).catch(() => {
      backToShownYear();
      loadFailure();
    });
  }

  useEffect(() => {
    load().catch(loadFailure);
  }, [load, loadFailure]);

  async function mark(vendorId: string, is1099: boolean) {
    const res = await sendJson("/api/finance/contractors", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ vendorId, is1099 }),
    });
    const j = res.j;
    // No answer: the vendor may have changed. The worksheet is read again so the person can see where it stands before
    // pressing again (supervisor B2: nothing re-read it, so "check" had nothing new to check).
    if (res.unknown) {
      toast.error(UNSURE_TITLE, j.error);
      load(year ?? undefined).catch(loadFailure);
      return;
    }
    if (!res.ok) { return toast.error(j.error ?? "Could not update the vendor."); }
    toast.success(is1099 ? "Marked as a 1099 contractor" : "No longer 1099-reportable");
    load(year ?? undefined).catch(loadFailure);
  }

  function exportCsv() {
    // Routed through csvSafe — a vendor name is user-supplied text, and an export is where it reaches a
    // spreadsheet that will happily execute it.
    const csv = toCsv(
      rows.map((r) => ({
        Vendor: r.vendor_name,
        "Taxpayer ID": r.tax_id ?? "",
        Classification: r.tax_classification ?? "",
        Payments: r.payment_count,
        "Total paid": r.total_paid,
        Reportable: r.meets_threshold ? "Yes" : "Below threshold",
      })),
      ["Vendor", "Taxpayer ID", "Classification", "Payments", "Total paid", "Reportable"],
    );
    const blob = new Blob([csv], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `1099-worksheet-${year ?? "current"}.csv`;
    a.click();
    URL.revokeObjectURL(url); // release the blob URL — click() has already fired the download
  }

  if (loadFailed) return <FinanceLoadFailed feature="Contractors" reason={loadError} />;

  const reportable = rows.filter((r) => r.meets_threshold);
  const total = reportable.reduce((s, r) => s + Number(r.total_paid || 0), 0);

  return (
    <>
      <TopBar title="Contractors (1099)" />
      <FinanceNav />
      <main className="mx-auto max-w-5xl px-4 py-6 space-y-6">
        {loadError && (
          <LoadFailedLine onRetry={() => load(shownYear.current ?? undefined).catch(loadFailure)} className="rounded-lg border border-red-300 bg-red-50 p-4 text-sm text-red-800">
            {/* The route's own sentence is often this one, so it is said once (supervisor 2026-12-24). */}
            Could not load the 1099 worksheet{loadErrorSuffix(loadError, "the 1099 worksheet")}.
          </LoadFailedLine>
        )}

        {/* Figures and empty states wait for the first load that succeeds: before it, a $0.00 total or an empty list would
            claim there is nothing (supervisor review 2026-12-24). A year switch or a reload that fails later keeps what was
            last loaded under the banner, still labelled with its own year. */}
        {loaded ? (
        <>

        {/* BLOCKERS FIRST. The number is the easy part; the missing taxpayer ID is what ruins the filing. */}
        {blockersUnknown && (
          // Try again reads the page again for the year on screen, as the banner does (supervisor round 7, 2026-12-24).
          <LoadFailedLine onRetry={() => load(shownYear.current ?? undefined).catch(loadFailure)} className="rounded-lg border border-neutral-300 bg-neutral-50 p-3 text-sm text-neutral-700">
            We couldn&apos;t check for filing blockers. That is not the same as there being none.
          </LoadFailedLine>
        )}
        {!blockersUnknown && blockers && blockers.length > 0 && (
          <div className="rounded-lg border border-red-300 bg-red-50 p-4 text-sm text-red-800">
            <div className="flex items-start gap-2">
              <AlertTriangle size={18} className="mt-0.5 shrink-0" />
              <div>
                <div className="font-semibold">
                  {blockers.length} {blockers.length === 1 ? "contractor" : "contractors"} cannot be filed
                  for.
                </div>
                <ul className="mt-2 space-y-1">
                  {blockers.map((b) => (
                    <li key={b.vendor_id}>
                      <strong>{b.vendor_name}</strong> — paid {formatMoney(b.total_paid)}. {b.problem}.
                    </li>
                  ))}
                </ul>
                <p className="mt-2">
                  Collect this <strong>now</strong>, not in January. A contractor who has moved on is very
                  hard to reach, and the deadline will not move.
                </p>
              </div>
            </div>
          </div>
        )}

        <div className="rounded-lg border border-neutral-200 p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-xs uppercase tracking-wide text-neutral-500">
                Reportable contractor payments · {yearLabel}
              </div>
              <div className="mt-1 text-3xl font-bold tabular-nums">{formatMoney(total)}</div>
              <p className="mt-1 text-sm text-neutral-600">
                Across {reportable.length} {reportable.length === 1 ? "contractor" : "contractors"} at or
                above the reporting threshold. This is <strong>cash actually paid</strong> during{" "}
                {yearLabel} — not what was billed. A bill dated December and paid in January belongs on next
                year&apos;s form.
              </p>
            </div>
            <div className="flex items-end gap-2">
              <label className="text-xs text-neutral-600">
                Tax year
                <input
                  type="number"
                  name="taxYear"
                  min={2000}
                  max={2100}
                  value={yearText}
                  onChange={(e) => pickYear(e.target.value)}
                  className="mt-1 block w-24 rounded-md border border-neutral-300 px-2 py-1.5 text-sm tabular-nums"
                />
              </label>
              <button
                onClick={exportCsv}
                disabled={rows.length === 0}
                className="inline-flex items-center gap-1 rounded-md border border-neutral-300 px-3 py-1.5 text-sm disabled:opacity-40"
              >
                <Download size={14} /> Export
              </button>
            </div>
          </div>
        </div>

        <section className="overflow-x-auto rounded-lg border border-neutral-200">
          <table className="w-full text-sm">
            <thead className="bg-neutral-50 text-left text-neutral-600">
              <tr>
                <th className="px-3 py-2">Contractor</th>
                <th className="px-3 py-2">Taxpayer ID</th>
                <th className="px-3 py-2 text-right">Payments</th>
                <th className="px-3 py-2 text-right">Paid in {yearLabel}</th>
                <th className="px-3 py-2">Reportable</th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-3 py-10 text-center text-sm text-neutral-500">
                    <HardHat className="mx-auto mb-2 text-neutral-400" size={20} />
                    No contractor payments in {yearLabel}. Mark a vendor as a contractor below if one is missing.
                  </td>
                </tr>
              )}
              {/* Sub-threshold contractors stay VISIBLE (greyed). Hiding them would remove the only way a
                  filer could notice that someone they paid is missing from the list. */}
              {rows.map((r) => (
                <tr
                  key={r.vendor_id}
                  className={`border-t border-neutral-100 ${r.meets_threshold ? "" : "text-muted"}`}
                >
                  <td className="px-3 py-2 font-medium">{r.vendor_name}</td>
                  <td className="px-3 py-2 font-mono text-xs">
                    {r.missing_tax_id ? (
                      <span className="rounded bg-red-100 px-1.5 py-0.5 text-red-800">Missing</span>
                    ) : (
                      r.tax_id
                    )}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">{r.payment_count}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{formatMoney(r.total_paid)}</td>
                  <td className="px-3 py-2">
                    {r.meets_threshold ? (
                      <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs text-emerald-800">
                        Files a 1099
                      </span>
                    ) : (
                      <span className="text-xs">Below threshold</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <section className="rounded-lg border border-neutral-200 p-4">
          <h2 className="text-sm font-medium">Which vendors are contractors?</h2>
          <p className="mt-1 text-xs text-neutral-500">
            We don&apos;t guess this. Whether someone is 1099-reportable is a fact about your legal
            relationship with them — a company isn&apos;t reportable, a sole trader usually is. Mark them
            here, and the payments already in the ledger will be picked up automatically.
          </p>
          <ul className="mt-3 divide-y divide-neutral-100">
            {vendors.map((v) => (
              <li key={v.id} className="flex items-center justify-between py-2 text-sm">
                <span>
                  {v.name}
                  {v.is_1099 && !v.tax_id && (
                    <span className="ml-2 rounded bg-red-100 px-1.5 py-0.5 text-xs text-red-800">
                      No taxpayer ID
                    </span>
                  )}
                </span>
                <label className="flex items-center gap-1.5 text-xs text-neutral-600">
                  <input
                    type="checkbox"
                    checked={v.is_1099}
                    onChange={(e) => mark(v.id, e.target.checked)}
                    className="accent-ember-400"
                  />
                  1099 contractor
                </label>
              </li>
            ))}
          </ul>
        </section>
        </>
        ) : (
          !loadError && <p className="text-sm text-neutral-500" role="status">Loading the 1099 worksheet…</p>
        )}
      </main>
    </>
  );
}
