"use client";

import { useCallback, useEffect, useState } from "react";
import { Eye } from "lucide-react";
import { SCORECARD_LABEL, SCORECARDS, SCORE_VISIBILITIES, VISIBILITY_LABEL, type Scorecard, type ScoreVisibility } from "@/lib/coach/pitchScore/scoreVisibility";

/**
 * Who sees each scorecard's results (RSS Phase 11, 0401; Gong F15.12). A company admin picks per scorecard; everyone
 * else sees the setting read-only. The database enforces it on every score screen; this only chooses it.
 */
export function ScoreVisibilityPanel() {
  const [settings, setSettings] = useState<Record<Scorecard, ScoreVisibility> | null>(null);
  const [canEdit, setCanEdit] = useState(false);
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState<Scorecard | null>(null);
  // Said inline (the panel also sits on pages without a toast provider).
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/coach/sales-session/score-visibility");
      if (!r.ok) throw new Error();
      const d = (await r.json()) as { settings: Record<Scorecard, ScoreVisibility>; canEdit: boolean };
      setSettings(d.settings);
      setCanEdit(d.canEdit);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const save = async (scorecard: Scorecard, visibility: ScoreVisibility) => {
    setSaving(scorecard);
    try {
      const r = await fetch("/api/coach/sales-session/score-visibility", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ scorecard, visibility }) });
      const d = (await r.json().catch(() => null)) as { error?: string } | null;
      if (!r.ok) {
        setNote({ ok: false, text: d?.error ?? "Couldn't save. Nothing changed." });
        return;
      }
      setSettings((s) => (s ? { ...s, [scorecard]: visibility } : s));
      setNote({ ok: true, text: `Saved: ${SCORECARD_LABEL[scorecard]} results — ${VISIBILITY_LABEL[visibility].toLowerCase()}.` });
    } catch {
      setNote({ ok: false, text: "Couldn't save. Nothing changed." });
    } finally {
      setSaving(null);
    }
  };

  return (
    <section className="rounded-2xl border border-default bg-surface p-4 space-y-3">
      <div className="flex items-center gap-1.5">
        <Eye className="w-3.5 h-3.5 text-brand" aria-hidden />
        <h2 className="text-sm font-semibold text-primary">Who sees scores</h2>
      </div>
      <p className="text-xs text-secondary leading-relaxed">
        For each scorecard, who can see its results — past and future. A call&apos;s scorecard is its channel (in person, or
        phone &amp; video). It applies on every screen: the score panel, boards, search, disputes, Ask and alerts — and to
        what is built from the scores, so the scored recordings list and the patterns follow it too (the calls themselves
        stay in each rep&apos;s history). {canEdit ? "" : "Only a company admin can change it."}
      </p>
      {failed ? (
        <p role="alert" className="text-xs text-secondary">
          Couldn&apos;t load this setting.{" "}
          <button type="button" className="underline" onClick={() => void load()}>
            Try again
          </button>
        </p>
      ) : !settings ? (
        <p className="text-xs text-muted">Loading…</p>
      ) : (
        <div className="space-y-2">
          {SCORECARDS.map((card) => (
            <label key={card} className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <span className="text-primary">{SCORECARD_LABEL[card]}</span>
              <select
                aria-label={`Who sees ${SCORECARD_LABEL[card]} results`}
                className="rounded-lg border border-default bg-base px-2 py-1 text-sm text-primary disabled:opacity-60"
                value={settings[card]}
                disabled={!canEdit || saving !== null}
                onChange={(e) => void save(card, e.target.value as ScoreVisibility)}
              >
                {SCORE_VISIBILITIES.map((v) => (
                  <option key={v} value={v}>
                    {VISIBILITY_LABEL[v]}
                  </option>
                ))}
              </select>
            </label>
          ))}
          {note && (
            <p role="status" className={`text-xs ${note.ok ? "text-secondary" : "text-red-600 dark:text-red-400"}`}>
              {note.text}
            </p>
          )}
        </div>
      )}
    </section>
  );
}
