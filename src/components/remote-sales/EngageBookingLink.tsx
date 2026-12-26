"use client";

import { useEffect, useState } from "react";
import { CalendarClock } from "lucide-react";
import LoadFailedLine from "@/components/ui/LoadFailedLine";
import { answerMayHaveLanded } from "@/lib/http/fetchJson";

// No answer, or a gateway page with no sentence: the link may have been saved. The newest row is the link, so saving the
// same link again is safe (sweep 2026-12-26).
const SAVE_NO_ANSWER = "The server did not answer, so your booking link may or may not have been saved. Saving it again is safe.";

/**
 * Your booking link (0489; Gong gap C-ENG-52): the link to your own scheduling page (Calendly, Chili Piper, a calendar's
 * booking page — whatever you use), filled into emails as {my_booking_link}. Nothing is connected; the link is text.
 */
export function EngageBookingLink() {
  const [saved, setSaved] = useState<string | null | undefined>(undefined);
  const [failed, setFailed] = useState(false);
  // Bumped by Try again: the read runs again.
  const [attempt, setAttempt] = useState(0);
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => {
    let live = true;
    fetch("/api/coach/remote/engage/booking-link", { cache: "no-store" })
      .then(async (r) => {
        if (!r.ok) throw new Error(String(r.status));
        const j = (await r.json()) as { url?: unknown };
        if (j.url !== null && typeof j.url !== "string") throw new Error("shape");
        if (live) {
          setSaved(j.url as string | null);
          setValue((j.url as string | null) ?? "");
        }
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [attempt]);
  const save = async (url: string | null) => {
    setBusy(true);
    setMsg(null);
    try {
      const r = await fetch("/api/coach/remote/engage/booking-link", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ url }) });
      const j = (await r.json().catch(() => ({}))) as { url?: string | null; error?: string };
      if (!r.ok) return setMsg({ ok: false, text: answerMayHaveLanded(r.status, j) ? SAVE_NO_ANSWER : j.error ?? "Couldn't save your booking link." });
      setSaved(j.url ?? null);
      setValue(j.url ?? "");
      setMsg({ ok: true, text: j.url ? "Saved. {my_booking_link} now fills with it." : "Removed. {my_booking_link} shows as a gap until you add one." });
    } catch {
      setMsg({ ok: false, text: SAVE_NO_ANSWER });
    } finally {
      setBusy(false);
    }
  };
  if (failed) return <LoadFailedLine onRetry={() => { setFailed(false); setAttempt((n) => n + 1); }} className="text-xs text-secondary">Couldn&apos;t read your booking link.</LoadFailedLine>;
  if (saved === undefined) return null;
  const changed = value.trim() !== (saved ?? "");
  return (
    <section aria-label="Your booking link" className="flex flex-wrap items-center gap-2 rounded-xl border border-default bg-surface p-3 text-xs">
      <CalendarClock className="h-4 w-4 text-brand" aria-hidden />
      <span className="font-semibold text-primary">Your booking link</span>
      <input
        value={value}
        onChange={(e) => setValue(e.currentTarget.value)}
        maxLength={300}
        inputMode="url"
        placeholder="https://… your scheduling page"
        aria-label="Booking link"
        className="min-w-0 flex-1 rounded-lg border border-default bg-base px-2 py-1 text-primary"
      />
      <button type="button" disabled={busy || !changed || !value.trim()} onClick={() => void save(value)} className="rounded-lg bg-brand px-2.5 py-1 font-semibold text-black disabled:opacity-50">Save</button>
      {saved && <button type="button" disabled={busy} onClick={() => void save(null)} className="text-muted hover:text-primary">Remove</button>}
      <span className="w-full text-[11px] text-muted">Use {"{my_booking_link}"} in a template or step; it fills with this link for whoever works the step.</span>
      {msg && <span role="status" className={`w-full text-[11px] ${msg.ok ? "text-secondary" : "text-primary"}`}>{msg.text}</span>}
    </section>
  );
}
