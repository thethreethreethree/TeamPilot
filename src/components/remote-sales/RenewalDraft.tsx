"use client";

import { useState } from "react";
import { Copy, Sparkles } from "lucide-react";
import { errorText } from "@/lib/http/errorText";

/**
 * Gong gap C-ACCT-08: draft the renewal email on a renewal deal (0479). The draft is written from the deal's newest
 * calls by the coach and shown here for the rep to read, change and send from their own mail — nothing is sent or
 * saved (§3.3). The bell's renewal alert opens the deal this sits on.
 */
export function RenewalDraft({ dealId, closeDate, contacts }: { dealId: string; closeDate: string | null; contacts: Array<{ id: string; name: string }> }) {
  const [contactId, setContactId] = useState(contacts[0]?.id ?? "");
  const [draft, setDraft] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  const run = async () => {
    setBusy(true);
    setNote(null);
    setCopied(false);
    try {
      const r = await fetch(`/api/coach/remote/prospects/${dealId}/renewal-draft`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(contactId ? { contactId } : {}) });
      const j = (await r.json().catch(() => ({}))) as { draft?: string | null; suppressed?: boolean; error?: string };
      if (!r.ok) throw new Error(j.error ?? "Couldn't draft the email — try again.");
      if (j.suppressed) {
        setDraft(null);
        setNote("The coach isn't writing drafts on this account right now.");
        return;
      }
      setDraft(j.draft ?? "");
    } catch (e) {
      setNote(errorText(e, "Couldn't draft the email — try again."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-label="Renewal email" className="space-y-2 rounded-lg border border-default bg-base/40 p-2">
      <p className="text-[11px] font-semibold uppercase tracking-wider text-muted">Renewal{closeDate ? ` — ${closeDate}` : ""}</p>
      <div className="flex flex-wrap items-center gap-2 text-xs">
        {contacts.length > 0 && (
          <label className="flex items-center gap-1 text-secondary">
            To
            <select value={contactId} onChange={(e) => setContactId(e.currentTarget.value)} aria-label="Write to" className="rounded-lg border border-default bg-surface px-2 py-1 text-xs text-primary">
              {contacts.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              <option value="">The customer (no name)</option>
            </select>
          </label>
        )}
        <button type="button" onClick={() => void run()} disabled={busy} className="inline-flex items-center gap-1 rounded-lg border border-default px-2 py-1 text-xs text-primary hover:bg-surface-raised disabled:opacity-50">
          <Sparkles className="h-3.5 w-3.5" aria-hidden /> {busy ? "Drafting…" : draft ? "Draft again" : "Draft the renewal email"}
        </button>
      </div>
      {note && <p role="status" className="text-xs text-amber-700 dark:text-amber-300">{note}</p>}
      {draft !== null && (
        <>
          <textarea value={draft} onChange={(e) => setDraft(e.currentTarget.value)} rows={8} aria-label="Renewal email draft" className="w-full rounded-lg border border-default bg-surface p-2 text-sm text-primary" />
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void navigator.clipboard?.writeText(draft).then(() => setCopied(true), () => setNote("Couldn't copy — select the text and copy it."))}
              className="inline-flex items-center gap-1 rounded-lg border border-default px-2 py-1 text-xs text-primary hover:bg-surface-raised"
            >
              <Copy className="h-3.5 w-3.5" aria-hidden /> {copied ? "Copied" : "Copy"}
            </button>
            <p className="text-[11px] text-secondary">Written from this deal&apos;s calls. Read it and change anything before you send it — nothing is sent from here.</p>
          </div>
        </>
      )}
    </section>
  );
}
