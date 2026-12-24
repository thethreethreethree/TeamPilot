"use client";

import { useEffect, useState } from "react";
import LoadFailedLine from "@/components/ui/LoadFailedLine";
import { EyeOff } from "lucide-react";
import { REP_FEATURE_KEYS, REP_FEATURE_LABEL, type RepFeature } from "@/lib/coach/remote/repFeatures";
import { errorText } from "@/lib/http/errorText";
import { namingSignedOut } from "@/lib/http/signedOut";

/**
 * "What reps see" (0497; founder "Online sales coach revision", 2026-12-13). In Coaching mode a rep sees Profile, Recordings,
 * Library, Objections, Role-play and Leaderboard; every other feature is hidden, never deleted. On the onboarding call the admin
 * asks "what's missing?" and ticks it here — it appears in that company's reps' Coaching tabs. Managers and admins
 * always see everything. The server decides who may change it (`canManage`); a failed load or save says so.
 */
export function RepFeaturesPanel() {
  const [shown, setShown] = useState<RepFeature[] | null>(null);
  const [canManage, setCanManage] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  // Try again shows Loading and reads once more (2026-12-24 sweep: the line said to reload).
  const [attempt, setAttempt] = useState(0);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    fetch("/api/coach/remote/settings/rep-features", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d: { shown?: RepFeature[]; canManage?: boolean; notReady?: string }) => {
        if (!live) return;
        setShown(d.shown ?? []);
        setCanManage(!!d.canManage);
        setNote(d.notReady ?? null);
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [attempt]);

  const toggle = async (k: RepFeature) => {
    if (!shown) return;
    const next = shown.includes(k) ? shown.filter((x) => x !== k) : [...shown, k];
    setSaving(true);
    setMsg(null);
    try {
      const r = await fetch("/api/coach/remote/settings/rep-features", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ shown: next }) });
      const d = (namingSignedOut(r.status, await r.json().catch(() => ({})))) as { shown?: RepFeature[]; error?: string };
      if (!r.ok) throw new Error(d.error ?? "Couldn't save.");
      setShown(d.shown ?? next);
      setMsg("Saved. Reps see the change next time they open Remote Sales.");
    } catch (e) {
      setMsg(errorText(e, "Couldn't save."));
    } finally {
      setSaving(false);
    }
  };

  return (
    <section aria-label="What reps see" className="mx-auto mb-4 max-w-6xl rounded-xl border border-default bg-surface p-4">
      <h2 className="flex items-center gap-2 text-sm font-semibold text-primary">
        <EyeOff className="h-4 w-4 text-brand" aria-hidden /> What reps see
      </h2>
      <p className="mt-1 text-xs text-secondary">
        In Coaching mode reps see Profile, Recordings, Library, Objections, Role-play and Leaderboard. Everything else is hidden from them, not deleted. Tick a feature to show it to your reps; managers and admins always see everything.
      </p>
      {failed ? (
        <LoadFailedLine
          onRetry={() => {
            setFailed(false);
            setAttempt((n) => n + 1);
          }}
          className="mt-2 text-xs text-amber-700 dark:text-amber-300">
          Couldn&apos;t load this setting.
        </LoadFailedLine>
      ) : shown === null ? (
        <p className="mt-2 text-xs text-muted">Loading…</p>
      ) : (
        <>
          {note && <p className="mt-2 text-xs text-amber-700 dark:text-amber-300">{note}</p>}
          <div className="mt-2 flex flex-wrap gap-3">
            {REP_FEATURE_KEYS.map((k) => (
              <label key={k} className="inline-flex items-center gap-1.5 text-xs text-primary">
                <input type="checkbox" checked={shown.includes(k)} disabled={!canManage || saving || !!note} onChange={() => void toggle(k)} /> {REP_FEATURE_LABEL[k]}
              </label>
            ))}
          </div>
          {!canManage && <p className="mt-2 text-[11px] text-muted">Only a company admin can change this.</p>}
          {msg && <p role="status" className="mt-2 text-[11px] text-secondary">{msg}</p>}
        </>
      )}
    </section>
  );
}
