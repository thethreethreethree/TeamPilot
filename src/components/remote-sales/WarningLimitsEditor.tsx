"use client";

import { useEffect, useState } from "react";
import { DEFAULT_RISK_LIMITS, RISK_LIMIT_BOUNDS, type RiskLimits } from "@/lib/coach/remote/dealRisk";
import { forgetRiskLimits } from "@/lib/hooks/useRiskLimits";
import LoadFailedLine from "@/components/ui/LoadFailedLine";

/**
 * The company's deal-warning limits (R4, 0407; Gong F20.5): when a deal counts as gone quiet, ghosted, short of
 * contacts, or close enough to check power and pricing. A manager or admin sets them; the board, the panel, Ask and
 * the nightly record all use them. Shown to those who can edit (the board's Stages button's rule).
 */
const FIELDS: Array<{ key: keyof RiskLimits; label: string; unit: string }> = [
  { key: "quietDays", label: "Gone quiet: no call in", unit: "days" },
  { key: "ghostedDays", label: "Ghosted: the customer hasn't spoken on a call in", unit: "days" },
  { key: "minContacts", label: "Few contacts: fewer than", unit: "people on the deal" },
  { key: "fewContactsAfterDays", label: "… once the deal has been open", unit: "days" },
  { key: "closeWindowDays", label: "Near close (power and pricing checks): closing within", unit: "days" },
];

export function WarningLimitsEditor({ onSaved }: { onSaved: () => void }) {
  const [vals, setVals] = useState<Record<keyof RiskLimits, string> | null>(null);
  const [failed, setFailed] = useState(false);
  // Bumped by Try again: the read runs again.
  const [attempt, setAttempt] = useState(0);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    fetch("/api/coach/remote/deal-warning-limits", { cache: "no-store" })
      .then(async (r) => {
        if (!r.ok) throw new Error();
        const j = (await r.json()) as { limits: RiskLimits };
        setVals(Object.fromEntries(FIELDS.map((f) => [f.key, String(j.limits[f.key])])) as Record<keyof RiskLimits, string>);
      })
      .catch(() => setFailed(true));
  }, [attempt]);
  if (failed) return <LoadFailedLine onRetry={() => { setFailed(false); setAttempt((n) => n + 1); }} className="text-xs text-secondary">Couldn&apos;t load the warning limits.</LoadFailedLine>;
  if (!vals) return <p className="text-xs text-muted">Loading…</p>;
  const parsed = Object.fromEntries(FIELDS.map((f) => [f.key, Number(vals[f.key])])) as RiskLimits;
  const bad = FIELDS.filter((f) => {
    // A cleared box isn't 0 (review 2026-11-30: Number("") is 0, which passes the 0–365 check).
    if (vals[f.key].trim() === "") return true;
    const v = parsed[f.key];
    const [lo, hi] = RISK_LIMIT_BOUNDS[f.key];
    return !Number.isInteger(v) || v < lo || v > hi;
  });
  const save = async (body: RiskLimits) => {
    setSaving(true);
    setMsg(null);
    try {
      const r = await fetch("/api/coach/remote/deal-warning-limits", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const j = (await r.json().catch(() => null)) as { error?: string } | null;
      if (!r.ok) return setMsg(j?.error ?? "Couldn't save. Nothing changed.");
      forgetRiskLimits();
      onSaved();
    } catch {
      // No answer is not "nothing changed": the save may have landed. Setting the same limits twice is harmless.
      setMsg("The server did not answer, so these limits may or may not have saved. Saving again is safe.");
    } finally {
      setSaving(false);
    }
  };
  return (
    <section aria-label="Warning limits" className="space-y-2 rounded-xl border border-default bg-surface p-3 text-xs">
      <p className="text-secondary">When a deal gets each warning. Your whole company uses these, on every pipeline screen, in Ask and in the nightly record.</p>
      <p className="text-muted">A new deal with no call yet counts as gone quiet once it has been in the pipeline longer than the gone-quiet limit below. Lowering &quot;gone quiet&quot; can make gone-quiet agents act on many deals the next night.</p>
      {FIELDS.map((f) => (
        <label key={f.key} className="flex flex-wrap items-center gap-2 text-primary">
          {f.label}
          <input
            type="number"
            inputMode="numeric"
            min={RISK_LIMIT_BOUNDS[f.key][0]}
            max={RISK_LIMIT_BOUNDS[f.key][1]}
            value={vals[f.key]}
            onChange={(e) => setVals({ ...vals, [f.key]: e.currentTarget.value })}
            aria-label={`${f.label} (${f.unit})`}
            className="w-16 rounded border border-default bg-base px-1.5 py-0.5 text-primary"
          />
          <span className="text-muted">{f.unit} (standard {DEFAULT_RISK_LIMITS[f.key]})</span>
        </label>
      ))}
      {bad.length > 0 && <p className="text-amber-700 dark:text-amber-300">Each is a whole number in its range (for example 1–365 days).</p>}
      {msg && <p role="status" className="text-amber-700 dark:text-amber-300">{msg}</p>}
      <div className="flex gap-2">
        <button type="button" disabled={saving || bad.length > 0} onClick={() => void save(parsed)} className="rounded-lg bg-brand px-3 py-1 font-semibold text-black disabled:opacity-50">Save limits</button>
        <button type="button" disabled={saving} onClick={() => void save(DEFAULT_RISK_LIMITS)} className="rounded-lg border border-default px-3 py-1 text-primary disabled:opacity-50">Use the standard limits</button>
      </div>
    </section>
  );
}
