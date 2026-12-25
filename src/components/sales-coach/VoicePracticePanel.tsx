"use client";

import { useCallback, useEffect, useState } from "react";
import { Mic } from "lucide-react";
import { errorText } from "@/lib/http/errorText";
import LoadFailedLine from "@/components/ui/LoadFailedLine";

/**
 * Voice practice minutes (0538; D9, founder picker 2026-12-15 "Build, capped"). Company admins set how many minutes a
 * month reps may practice out loud: the rep's speech is transcribed and the prospect answers in a voice, both paid per
 * minute. Off until an admin sets a number; text practice is never limited. Shows this month's use, from the AI usage
 * ledger the cap is counted from. Hidden for anyone who can't manage it.
 */
type State = { state: "off" | "ok" | "used_up"; capMinutes: number | null; usedMinutes: number; canManage: boolean; min: number; max: number; notReady?: string };

export function VoicePracticePanel() {
  const [d, setD] = useState<State | null>(null);
  const [failed, setFailed] = useState(false);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    setFailed(false);
    try {
      const r = await fetch("/api/coach/remote/settings/voice-practice", { cache: "no-store" });
      if (!r.ok) throw new Error(String(r.status));
      const j = (await r.json()) as State;
      setD(j);
      setDraft(j.capMinutes != null ? String(j.capMinutes) : "");
    } catch {
      setFailed(true);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const save = async (body: { minutesPerMonth: number } | { off: true }) => {
    setBusy(true);
    setMsg(null);
    try {
      const r = await fetch("/api/coach/remote/settings/voice-practice", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const j = (await r.json().catch(() => ({}))) as { error?: string };
      if (!r.ok) throw new Error(j.error ?? "Couldn't save the voice practice minutes.");
      setMsg("off" in body ? "Voice practice is off." : "Saved.");
      await load();
    } catch (e) {
      setMsg(errorText(e, "Couldn't save the voice practice minutes."));
    } finally {
      setBusy(false);
    }
  };

  if (d && !d.canManage) return null;
  const n = Number(draft);
  const valid = d != null && Number.isInteger(n) && n >= d.min && n <= d.max;
  return (
    <section aria-label="Voice practice" className="rounded-2xl border border-default bg-surface p-4 space-y-3">
      <div className="flex items-center gap-1.5">
        <Mic className="w-3.5 h-3.5 text-brand" aria-hidden />
        <h2 className="text-sm font-semibold text-primary">Voice practice</h2>
      </div>
      <p className="text-xs text-secondary leading-relaxed">
        Reps can practice role-plays out loud: they speak their lines and the prospect answers in a voice. Each minute is
        paid for, so voice is off until you set a monthly limit. Typed practice is never limited.
      </p>
      {failed && !d ? (
        <LoadFailedLine onRetry={() => load()} className="text-xs text-secondary">Couldn&apos;t check this month&apos;s voice practice minutes.</LoadFailedLine>
      ) : !d ? (
        <p className="text-xs text-muted">Loading…</p>
      ) : (
        <>
          {/* The re-read after a save that fails keeps the panel and its "Saved." line, so a limit that landed is not hidden. */}
          {failed && <LoadFailedLine onRetry={() => load()} className="text-xs text-amber-700 dark:text-amber-300">The last refresh did not finish. What is shown is from the last load and may be out of date.</LoadFailedLine>}
          {d.notReady && <p className="text-xs text-amber-700 dark:text-amber-300">{d.notReady}</p>}
          <p className="text-xs text-primary" aria-label="Voice practice this month">
            {d.capMinutes == null
              ? "Off."
              : `${d.usedMinutes.toLocaleString()} of ${d.capMinutes.toLocaleString()} minutes used this month${d.state === "used_up" ? " — used up; reps type their lines until next month." : "."}`}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-2 text-xs text-secondary">
              Minutes a month
              <input
                type="number"
                inputMode="numeric"
                min={d.min}
                max={d.max}
                value={draft}
                onChange={(e) => setDraft(e.currentTarget.value)}
                aria-label="Voice practice minutes a month"
                className="w-28 rounded-lg border border-default bg-base px-2 py-1 text-xs text-primary"
              />
            </label>
            <button type="button" disabled={!valid || busy} onClick={() => void save({ minutesPerMonth: n })} className="rounded-lg bg-brand px-3 py-1 text-xs font-semibold text-white disabled:opacity-50">
              {d.capMinutes == null ? "Turn on" : "Save"}
            </button>
            {d.capMinutes != null && (
              <button type="button" disabled={busy} onClick={() => void save({ off: true })} className="text-xs text-secondary underline-offset-2 hover:underline disabled:opacity-50">
                Turn off
              </button>
            )}
          </div>
          {msg && <p className="text-xs text-secondary" role="status">{msg}</p>}
        </>
      )}
    </section>
  );
}
