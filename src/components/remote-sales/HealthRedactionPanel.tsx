"use client";

import { useCallback, useEffect, useState } from "react";
import { ShieldCheck } from "lucide-react";

/**
 * Health-detail redaction (RSS Phase 13, 0404; Gong F33.4): a company admin switches it on; everyone sees whether it's
 * on. Says exactly what is removed and what isn't. Makes no compliance claim (that wording is the founder's).
 */
export function HealthRedactionPanel() {
  const [on, setOn] = useState<boolean | null>(null);
  const [canEdit, setCanEdit] = useState(false);
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/coach/remote/settings/redaction");
      if (!r.ok) throw new Error();
      const d = (await r.json()) as { healthDetails?: unknown; canEdit?: unknown };
      if (typeof d.healthDetails !== "boolean") throw new Error();
      setOn(d.healthDetails);
      setCanEdit(d.canEdit === true);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const save = async (next: boolean) => {
    setSaving(true);
    setNote(null);
    try {
      const r = await fetch("/api/coach/remote/settings/redaction", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ healthDetails: next }) });
      const d = (await r.json().catch(() => null)) as { error?: string } | null;
      if (!r.ok) return setNote({ ok: false, text: d?.error ?? "Couldn't save. Nothing changed." });
      setOn(next);
      setNote({ ok: true, text: next ? "On: lines stored from within a minute lose these details." : "Off: within a minute, new lines keep these details (long numbers are still removed)." });
    } catch {
      setNote({ ok: false, text: "Couldn't save. Nothing changed." });
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="rounded-2xl border border-default bg-surface p-4 space-y-3">
      <div className="flex items-center gap-1.5">
        <ShieldCheck className="w-3.5 h-3.5 text-brand" aria-hidden />
        <h2 className="text-sm font-semibold text-primary">Remove health-type details from transcripts</h2>
      </div>
      <div className="text-xs text-secondary leading-relaxed space-y-1">
        <p>
          Long numbers (cards, accounts) are always removed. With this on, new transcript lines also lose: dates (written,
          typed or spoken), ages, ID numbers after a word like &quot;member&quot; or &quot;policy&quot; and letter-and-digit codes,
          street addresses and ZIP codes, email addresses and links, and a customer&apos;s job when it&apos;s said (&quot;I&apos;m a
          nurse&quot;). Each is replaced by a label, like [date removed]. It takes effect within a minute.
        </p>
        <p>
          Not caught: names and medical conditions. The recording itself isn&apos;t changed, and lines stored before you switch
          it on stay as they are. It also removes dates you may want, like a follow-up day.
        </p>
      </div>
      {failed ? (
        <p role="alert" className="text-xs text-secondary">
          Couldn&apos;t load this setting.{" "}
          <button type="button" className="underline" onClick={() => void load()}>
            Try again
          </button>
        </p>
      ) : on === null ? (
        <p className="text-xs text-muted">Loading…</p>
      ) : (
        <div className="space-y-2">
          <label className="flex items-center gap-2 text-sm text-primary">
            <input type="checkbox" checked={on} disabled={!canEdit || saving} onChange={(e) => void save(e.target.checked)} />
            {on ? "On for your company" : "Off for your company"}
          </label>
          {!canEdit && <p className="text-xs text-muted">Only a company admin can change it.</p>}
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
