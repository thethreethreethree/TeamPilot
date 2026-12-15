"use client";

import { useCallback, useEffect, useState } from "react";

/**
 * Remote Sales Macro Mode — the rep's own switch (0303), read once per screen and kept in sync across the shell, the
 * call page and the toggle through one window event (the pattern Sales Coach's Macro Mode uses, its own event name).
 * `enabled` is null while loading: callers render the full module until the answer arrives, never a guess.
 * The write is optimistic and corrected by what the database returns.
 */
const EVENT = "elostate:remote-macro-mode";
export const READ_FAILED = "Couldn't load your saved mode, so Coaching is shown. Pick a mode to set it.";

export function useRemoteMacroMode() {
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    // A failed read still falls back to Coaching (the full module, so nothing is hidden and the switch stays usable),
    // but it says so: showing the fallback as the rep's saved choice was a failed read dressed as data (audit 2026-12-15).
    const fallBack = () => {
      if (!live) return;
      setEnabled(false);
      setError(READ_FAILED);
    };
    fetch("/api/coach/remote/macro-mode", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d: { enabled?: boolean }) => live && setEnabled(Boolean(d.enabled)))
      .catch(fallBack);
    const on = (e: Event) => setEnabled(Boolean((e as CustomEvent).detail));
    window.addEventListener(EVENT, on);
    return () => {
      live = false;
      window.removeEventListener(EVENT, on);
    };
  }, []);

  const setMode = useCallback(async (next: boolean) => {
    setSaving(true);
    setError(null);
    window.dispatchEvent(new CustomEvent(EVENT, { detail: next }));
    try {
      const r = await fetch("/api/coach/remote/macro-mode", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ enabled: next }),
      });
      const d = (await r.json().catch(() => ({}))) as { enabled?: boolean; error?: string };
      // The rep's words are Coaching and Action (2026-12-13), never "Macro Mode" (review 2026-12-15).
      if (!r.ok) throw new Error(d.error ?? "Couldn't switch modes. Try again.");
      window.dispatchEvent(new CustomEvent(EVENT, { detail: Boolean(d.enabled) }));
    } catch (e) {
      window.dispatchEvent(new CustomEvent(EVENT, { detail: !next }));
      setError(e instanceof Error ? e.message : "Couldn't switch modes. Try again.");
    } finally {
      setSaving(false);
    }
  }, []);

  return { enabled, saving, error, setMode };
}
