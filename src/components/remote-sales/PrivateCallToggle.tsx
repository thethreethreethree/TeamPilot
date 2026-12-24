"use client";

import { useEffect, useState } from "react";
import LoadFailedLine from "@/components/ui/LoadFailedLine";
import { Eye, Loader2, Lock } from "lucide-react";
import { errorText } from "@/lib/http/errorText";
import { namingSignedOut } from "@/lib/http/signedOut";

/**
 * Make this call private (RSS Phase 15c, 0418/0419; Gong F9.19). The call's rep can make it private — then only they,
 * their managers (the reporting tree) and the company's admins see it, everywhere (lists, search, exports, the AI) —
 * and visible again (founder ruling 2026-11-30: managers keep seeing it). Those who still see it are told it's private.
 */
type Wire = { available: false } | { available: true; private: boolean; canSet: boolean };

export function PrivateCallToggle({ sessionId }: { sessionId: string }) {
  const url = `/api/coach/remote/${encodeURIComponent(sessionId)}/private`;
  const [wire, setWire] = useState<Wire | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  // A failed read hid the whole section, so nobody could tell whether the call was private (review 2026-12-17).
  const [readFailed, setReadFailed] = useState(false);
  // Try again checks once more (2026-12-24 sweep: the line said to reload the page).
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    fetch(url, { cache: "no-store" })
      .then(async (r) => (r.ok ? ((await r.json()) as Wire) : null))
      .then((w) => {
        if (!live) return;
        if (w) setWire(w);
        else setReadFailed(true);
      })
      .catch(() => live && setReadFailed(true));
    return () => {
      live = false;
    };
  }, [url, attempt]);

  if (!wire && readFailed) {
    return (
      <LoadFailedLine
        onRetry={() => {
          setReadFailed(false);
          setAttempt((n) => n + 1);
        }}
        className="text-[11px] text-muted">
        Couldn&apos;t check whether this call is private.
      </LoadFailedLine>
    );
  }
  if (!wire || !wire.available) return null;
  if (!wire.canSet && !wire.private) return null;

  const set = async (to: boolean) => {
    setBusy(true);
    setErr(null);
    try {
      const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ private: to }) });
      const j = (namingSignedOut(r.status, await r.json().catch(() => ({})))) as { error?: string };
      if (!r.ok) throw new Error(j.error ?? "Couldn't change that.");
      setWire({ ...wire, private: to });
      setConfirming(false);
    } catch (e) {
      setErr(errorText(e, "Couldn't change that."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-label="Private call" className="rounded-2xl border border-default bg-base p-4 space-y-1.5">
      {wire.private ? (
        <div className="flex flex-wrap items-center gap-2 text-xs text-secondary">
          <Lock className="h-3.5 w-3.5 text-brand" aria-hidden />
          <span>
            <span className="font-semibold text-primary">Private call.</span> Only {wire.canSet ? "you, your managers" : "its rep, the rep's managers"} and the company&apos;s admins can see it — colleagues and anyone it was shared with can&apos;t, in lists, search, exports or the coach.
          </span>
          {wire.canSet && (
            <button type="button" disabled={busy} onClick={() => void set(false)} className="inline-flex items-center gap-1 text-[11px] text-muted underline-offset-2 hover:text-primary hover:underline disabled:opacity-50">
              <Eye className="h-3 w-3" aria-hidden /> Make it visible again
            </button>
          )}
        </div>
      ) : confirming ? (
        <div className="space-y-1.5">
          <p className="text-xs text-secondary">
            Colleagues, and anyone it was shared with, will stop seeing this call: its recording, transcript, score and notes. Your managers and the company&apos;s admins still can. You can make it visible again at any time.
          </p>
          <div className="flex gap-2">
            <button type="button" disabled={busy} onClick={() => void set(true)} className="inline-flex items-center gap-1 rounded-lg bg-ember-400 px-3 py-1.5 text-xs font-semibold text-ink-950 disabled:opacity-50">
              {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <Lock className="h-3.5 w-3.5" aria-hidden />} Make private
            </button>
            <button type="button" onClick={() => setConfirming(false)} className="rounded-lg px-3 py-1.5 text-xs text-muted hover:text-primary">Cancel</button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => setConfirming(true)} className="inline-flex items-center gap-1.5 rounded-lg border border-default px-3 py-1.5 text-xs font-medium text-primary hover:bg-surface-raised">
            <Lock className="h-3.5 w-3.5" aria-hidden /> Make this call private
          </button>
          <span className="text-[11px] text-muted">For a call your colleagues shouldn&apos;t hear — a personal call recorded by mistake, say. Your managers still can.</span>
        </div>
      )}
      {err && <p className="text-xs text-amber-700 dark:text-amber-300" role="alert">{err}</p>}
    </section>
  );
}
