"use client";

import { useState } from "react";
import { UserX } from "lucide-react";
import { CitedAnswer, type Citation } from "@/components/sales-coach/CitedAnswer";
import { errorText } from "@/lib/http/errorText";

/**
 * Gong gap C-DEAL-70: hidden detractors on a deal. The rep says first who they think may be against it (optional); the
 * coach checks that against the deal's calls, then names any other customer-side person whose own words showed
 * resistance, each with the moments it rests on, and whether they are on the contact list. Nothing is saved or labelled.
 */
export function HiddenDetractors({ dealId }: { dealId: string }) {
  const [guess, setGuess] = useState("");
  const [res, setRes] = useState<{ answer: string; citations: Citation[] } | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const run = async () => {
    setBusy(true);
    setNote(null);
    try {
      const r = await fetch(`/api/coach/remote/prospects/${dealId}/detractors`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(guess.trim() ? { guess: guess.trim() } : {}) });
      const j = (await r.json().catch(() => ({}))) as { answer?: string | null; citations?: Citation[]; suppressed?: boolean; error?: string };
      if (!r.ok) throw new Error(j.error ?? "Couldn't read the deal's calls — try again.");
      if (j.suppressed) {
        setRes(null);
        setNote("The coach isn't answering on this account right now.");
        return;
      }
      setRes({ answer: j.answer ?? "", citations: Array.isArray(j.citations) ? j.citations : [] });
    } catch (e) {
      setNote(errorText(e, "Couldn't read the deal's calls — try again."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-label="Hidden detractors" className="space-y-2 rounded-lg border border-default bg-base/40 p-2">
      <p className="text-[11px] font-semibold uppercase tracking-wider text-muted">Hidden detractors</p>
      <label className="block text-xs text-secondary">
        Who do you think may be against this deal? (optional)
        <input value={guess} maxLength={200} onChange={(e) => setGuess(e.currentTarget.value)} aria-label="Who you think may be against this deal" className="mt-1 w-full rounded-lg border border-default bg-surface px-2 py-1 text-xs text-primary" />
      </label>
      <button type="button" onClick={() => void run()} disabled={busy} className="inline-flex items-center gap-1 rounded-lg border border-default px-2 py-1 text-xs text-primary hover:bg-surface-raised disabled:opacity-50">
        <UserX className="h-3.5 w-3.5" aria-hidden /> {busy ? "Reading the calls…" : res ? "Look again" : "Look for hidden detractors"}
      </button>
      {note && <p role="status" className="text-xs text-amber-700 dark:text-amber-300">{note}</p>}
      {res && (
        <>
          <CitedAnswer text={res.answer} citations={res.citations} />
          <p className="text-[11px] text-muted">From this deal&apos;s newest calls. Open the quoted moments before acting on it — nothing here is saved or shown to anyone else.</p>
        </>
      )}
    </section>
  );
}
