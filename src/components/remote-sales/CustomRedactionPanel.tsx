"use client";

import { useCallback, useEffect, useState } from "react";
import { EyeOff } from "lucide-react";

/**
 * Custom redaction terms (0474; Gong C-SEC-15): a company admin lists words and phrases — a product code name, a
 * partner, an internal system — removed from transcript lines stored from now on. The list is shown only to admins (it
 * can itself be what the company keeps out of sight); everyone else sees how many terms there are. Says exactly what
 * is and isn't covered. Makes no compliance claim (that wording is the founder's).
 */
export function CustomRedactionPanel() {
  const [terms, setTerms] = useState<string[] | null>(null);
  const [count, setCount] = useState<number | null>(null);
  const [canEdit, setCanEdit] = useState(false);
  const [text, setText] = useState("");
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/coach/remote/settings/redaction");
      if (!r.ok) throw new Error();
      const d = (await r.json()) as { termCount?: unknown; terms?: unknown; canEdit?: unknown };
      if (typeof d.termCount !== "number") throw new Error();
      setCount(d.termCount);
      setCanEdit(d.canEdit === true);
      const list = Array.isArray(d.terms) ? d.terms.filter((x): x is string => typeof x === "string") : null;
      setTerms(list);
      setText((list ?? []).join("\n"));
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const typed = text.split("\n").map((t) => t.replace(/\s+/g, " ").trim()).filter(Boolean);
  const changed = terms !== null && typed.join("\n") !== terms.join("\n");
  const save = async () => {
    setSaving(true);
    setNote(null);
    try {
      const r = await fetch("/api/coach/remote/settings/redaction", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ terms: text }) });
      const d = (await r.json().catch(() => null)) as { error?: string; terms?: string[] } | null;
      if (!r.ok || !d?.terms) return setNote({ ok: false, text: d?.error ?? "Couldn't save. Nothing changed." });
      setTerms(d.terms);
      setCount(d.terms.length);
      setText(d.terms.join("\n"));
      setNote({ ok: true, text: d.terms.length ? `Saved ${d.terms.length} term${d.terms.length === 1 ? "" : "s"}. Lines stored from within a minute lose them.` : "Saved: no custom terms. Within a minute, new lines keep everything these would have removed." });
    } catch {
      setNote({ ok: false, text: "Couldn't save. Nothing changed." });
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="rounded-2xl border border-default bg-surface p-4 space-y-3" aria-label="Custom redaction terms">
      <div className="flex items-center gap-1.5">
        <EyeOff className="w-3.5 h-3.5 text-brand" aria-hidden />
        <h2 className="text-sm font-semibold text-primary">Remove your own words from transcripts</h2>
      </div>
      <div className="text-xs text-secondary leading-relaxed space-y-1">
        <p>
          List words or phrases — a product code name, a partner, an internal system — one per line. Each is removed from
          new transcript lines and call notes wherever it&apos;s said as a whole word, in any capitals, and replaced by
          [term removed]. &quot;Acme&quot; goes; &quot;Acmeville&quot; stays.
        </p>
        <p>
          Not caught: a word the transcriber spells differently from your list (add each spelling), and the recording itself.
          Lines stored before you save stay as they are. Up to 100 terms, 2 to 60 characters each: letters, digits, spaces
          and &apos; &amp; . -
        </p>
      </div>
      {failed ? (
        <p role="alert" className="text-xs text-secondary">
          Couldn&apos;t load this setting.{" "}
          <button type="button" className="underline" onClick={() => void load()}>
            Try again
          </button>
        </p>
      ) : count === null ? (
        <p className="text-xs text-muted">Loading…</p>
      ) : canEdit && terms !== null ? (
        <div className="space-y-2">
          <textarea aria-label="Terms to remove, one per line" value={text} rows={6} maxLength={20_000} onChange={(e) => setText(e.target.value)}
            placeholder={"Project Falcon\nAcme Partners\nOrderHub"} className="w-full rounded-lg border border-default bg-base px-2 py-1.5 text-xs text-primary" />
          <div className="flex items-center gap-2">
            <button type="button" disabled={saving || !changed || typed.length > 100} onClick={() => void save()} className="rounded-lg bg-ember-400 px-3 py-1 text-xs font-semibold text-ink-950 disabled:opacity-60">
              {saving ? "Saving…" : "Save terms"}
            </button>
            <span className={`text-[11px] ${typed.length > 100 ? "text-secondary" : "text-muted"}`}>{typed.length} of 100</span>
          </div>
          {note && (
            <p role="status" className={`text-xs ${note.ok ? "text-secondary" : "text-red-600 dark:text-red-400"}`}>
              {note.text}
            </p>
          )}
        </div>
      ) : (
        <p className="text-xs text-secondary">
          {count === 0 ? "No custom terms are removed." : `${count} custom term${count === 1 ? " is" : "s are"} removed from new transcript lines.`} Only a company admin can see or change the list.
        </p>
      )}
    </section>
  );
}
