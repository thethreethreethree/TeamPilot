"use client";

import { useEffect, useState } from "react";
import { sendJson } from "@/lib/http/fetchJson";
import { useBusyLatch } from "@/lib/hooks/useSubmitLatch";
import LoadFailedLine from "@/components/ui/LoadFailedLine";

/**
 * The company's onboarding steps (0541; C-CS-08), managers only: one step per line, 1 to 12, each up to 60 characters.
 * Saving appends a new list (§3.1); ticks already made on a step that stays keep counting. Collapsed until opened.
 */
export function OnboardingStepsEditor({ onSaved }: { onSaved?: () => void } = {}) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  // A failed read offers Try again (2026-12-24 sweep: it said only to refresh the page).
  const [loadFailed, setLoadFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const { busy, run } = useBusyLatch();
  useEffect(() => {
    if (!open || text !== null) return;
    fetch("/api/coach/remote/onboarding-steps", { cache: "no-store" })
      .then(async (r) => {
        if (!r.ok) throw new Error();
        setText(((await r.json()) as { steps: string[] }).steps.join("\n"));
      })
      .catch(() => setLoadFailed(true));
  }, [open, text, attempt]);
  const steps = (text ?? "").split("\n").map((s) => s.trim()).filter(Boolean);
  const save = () =>
    run(async () => {
      setMsg(null);
      const r = await sendJson("/api/coach/remote/onboarding-steps", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ steps }) });
      setMsg(r.ok ? "Saved. Every customer's checklist now uses these steps." : (r.j?.error ?? "Couldn't save the steps."));
      // The list's progress counts come from the steps, so it re-reads after a save.
      // A save with no answer may have gone through: the list re-reads too, so its counts show what holds.
      if (r.ok || r.unknown) onSaved?.();
    });
  return (
    <details open={open} onToggle={(e) => setOpen(e.currentTarget.open)} className="rounded-xl border border-default bg-surface p-3 text-xs">
      <summary className="cursor-pointer font-semibold text-primary">Onboarding steps</summary>
      <p className="mt-2 text-secondary">The checklist every new customer works through after a win. One step per line, up to 12.</p>
      {loadFailed ? (
        <LoadFailedLine onRetry={() => { setLoadFailed(false); setAttempt((n) => n + 1); }} className="mt-2 text-amber-700 dark:text-amber-300">Couldn&apos;t load the onboarding steps.</LoadFailedLine>
      ) : null}
      {text === null && !msg && !loadFailed ? <p className="mt-2 text-muted">Loading…</p> : text !== null && (
        <>
          <textarea value={text} onChange={(e) => setText(e.currentTarget.value)} rows={Math.min(12, Math.max(4, steps.length + 1))} aria-label="Onboarding steps, one per line" className="mt-2 w-full max-w-md rounded-lg border border-default bg-base px-2 py-1 text-primary" />
          <div className="mt-1 flex items-center gap-2">
            <button type="button" disabled={busy || steps.length === 0 || steps.length > 12 || steps.some((s) => s.length > 60)} onClick={() => void save()} className="rounded-lg border border-default px-2 py-1 text-primary disabled:opacity-50">Save steps</button>
            <span className="text-muted">{steps.length} step{steps.length === 1 ? "" : "s"}</span>
          </div>
        </>
      )}
      {msg && <p role="status" className="mt-2 text-amber-700 dark:text-amber-300">{msg}</p>}
    </details>
  );
}
