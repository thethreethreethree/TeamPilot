"use client";

import { useEffect, useRef, useState } from "react";
import { Copy, Sparkles } from "lucide-react";
import { errorText } from "@/lib/http/errorText";

/**
 * A customer email drafted from a deal's calls, shown for the rep to read, change and send from their own mail —
 * nothing is sent or saved (§3.3). One shape for the deal's drafts: Win it back (C-AI-14, rescue-draft) and Before the
 * call (C-AI-47, pre-meeting-draft). `endpoint` is the draft route under the deal; the words are the caller's.
 */
export type DealEmailWords = { section: string; heading: string; button: string; textarea: string; footer: string };
export function DealEmailDraft({ dealId, contacts, endpoint, words }: { dealId: string; contacts: Array<{ id: string; name: string }>; endpoint: "rescue-draft" | "pre-meeting-draft" | "renewal-draft"; words: DealEmailWords }) {
  const [contactId, setContactId] = useState(contacts[0]?.id ?? "");
  const [draft, setDraft] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  // The text the coach last wrote, so a new draft that lands over the rep's own changes keeps them one press away
  // (the Co-pilot draft keeps what an agent typed the same way, A21).
  // What a new draft replaced, offered back. Putting it back offers what it replaced in turn ("draft"), so a line added
  // to the new draft is never lost by Put back (supervisor round 33).
  const [replaced, setReplaced] = useState<{ text: string; kind: "mine" | "draft" } | null>(null);
  // A put-back draft the rep had added to, which a later draft would otherwise drop: kept as an earlier version with
  // their changes, one press away (cross-exam round 35, D12). A list: a second round of put-back-and-add used to write
  // over the first earlier version, losing what the rep wrote there (cross-exam round 37, D3).
  const [earlier, setEarlier] = useState<string[]>([]);
  // The offer as last rendered: a Put back pressed while the coach writes is seen when the draft lands.
  const replacedRef = useRef(replaced);
  useEffect(() => {
    replacedRef.current = replaced;
  });
  // The box stays editable while the coach writes, so the text compared when a draft lands is what the box holds then,
  // not what it held when the button was pressed.
  const draftRef = useRef<string | null>(null);
  const writtenRef = useRef<string | null>(null);
  const showDraft = (v: string | null) => {
    draftRef.current = v;
    setDraft(v);
  };

  const run = async () => {
    setBusy(true);
    setNote(null);
    setCopied(false);
    try {
      const r = await fetch(`/api/coach/remote/prospects/${dealId}/${endpoint}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(contactId ? { contactId } : {}) });
      const j = (await r.json().catch(() => ({}))) as { draft?: string | null; suppressed?: boolean; error?: string };
      if (!r.ok) throw new Error(j.error ?? "Couldn't draft the email — try again.");
      if (j.suppressed) {
        // An edited draft stays on screen; the note says why no new one came.
        setNote("The coach isn't writing drafts on this account right now.");
        return;
      }
      const next = j.draft ?? "";
      const now = draftRef.current;
      // An unedited draft replaced by another keeps the earlier offer: the rep's changes stay one press away.
      const edited = now !== null && now.trim() !== "" && now !== writtenRef.current && now !== next;
      const prev = replacedRef.current;
      const kept = edited ? { text: now, kind: "mine" as const } : prev && prev.kind === "mine" ? prev : null;
      // An offered draft that differs from what the coach wrote holds the rep's own lines: never dropped.
      if (prev && prev.kind === "draft" && prev.text !== writtenRef.current && prev.text.trim() && kept?.text !== prev.text) {
        const keep = prev.text;
        setEarlier((list) => (list.includes(keep) ? list : [...list, keep]));
      }
      setReplaced(kept);
      writtenRef.current = next;
      showDraft(next);
    } catch (e) {
      setNote(errorText(e, "Couldn't draft the email — try again."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-label={words.section} className="space-y-2 rounded-lg border border-default bg-base/40 p-2">
      <p className="text-[11px] font-semibold uppercase tracking-wider text-muted">{words.heading}</p>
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
          <Sparkles className="h-3.5 w-3.5" aria-hidden /> {busy ? "Drafting…" : draft ? "Draft again" : words.button}
        </button>
      </div>
      {note && <p role="status" className="text-xs text-amber-700 dark:text-amber-300">{note}</p>}
      {replaced !== null && (
        <p role="status" className="flex flex-wrap items-center gap-2 text-xs text-secondary">
          {replaced.kind === "mine" ? "The new draft replaced your changes." : "Your changes replaced the new draft."}
          <button
            type="button"
            onClick={() => {
              const now = draftRef.current;
              showDraft(replaced.text);
              setReplaced(now !== null && now.trim() && now !== replaced.text ? { text: now, kind: replaced.kind === "mine" ? "draft" : "mine" } : null);
            }}
            className="font-semibold text-primary underline"
          >
            {replaced.kind === "mine" ? "Put back your changes" : "Put back the new draft"}
          </button>
        </p>
      )}
      {earlier.map((text, i) => (
        <p key={`${i}:${text}`} role="status" className="flex flex-wrap items-center gap-2 text-xs text-secondary">
          {earlier.length === 1 ? "An earlier version with your changes is kept." : `Earlier version ${i + 1} with your changes is kept.`}
          <button
            type="button"
            onClick={() => {
              const now = draftRef.current;
              showDraft(text);
              // What the box held goes in its place when it has the rep's own lines, so nothing they wrote is dropped.
              const keepNow = now !== null && now.trim() !== "" && now !== writtenRef.current && now !== text && !earlier.includes(now);
              setEarlier((list) => {
                const at = list.indexOf(text);
                if (at < 0) return list;
                const next = [...list];
                if (keepNow) next[at] = now;
                else next.splice(at, 1);
                return next;
              });
            }}
            className="font-semibold text-primary underline"
          >
            {earlier.length === 1 ? "Put back the earlier version" : `Put back earlier version ${i + 1}`}
          </button>
        </p>
      ))}
      {draft !== null && (
        <>
          <textarea value={draft} onChange={(e) => showDraft(e.currentTarget.value)} rows={8} aria-label={words.textarea} className="w-full rounded-lg border border-default bg-surface p-2 text-sm text-primary" />
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void navigator.clipboard?.writeText(draft).then(() => setCopied(true), () => setNote("Couldn't copy — select the text and copy it."))}
              className="inline-flex items-center gap-1 rounded-lg border border-default px-2 py-1 text-xs text-primary hover:bg-surface-raised"
            >
              <Copy className="h-3.5 w-3.5" aria-hidden /> {copied ? "Copied" : "Copy"}
            </button>
            <p className="text-[11px] text-secondary">{words.footer}</p>
          </div>
        </>
      )}
    </section>
  );
}
