"use client";

import { useEffect, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { FIELD_TYPES, MAX_FIELDS, parseFieldList, TYPE_WORD, type AiField, type FieldType } from "@/lib/coach/remote/revenue/aiFields";
import { errorText } from "@/lib/http/errorText";

/**
 * The company's AI fields (0470; Gong gap C-AI-09), on the Board for a manager or admin. Each field is a question the AI
 * answers from every deal's calls, in a type: text, yes/no, number, date or one of a list. Renaming a field or changing
 * its question keeps every deal's answers; changing its type starts that field fresh; removing it hides its answers
 * (they stay on record).
 */
type Draft = { id?: string; name: string; question: string; type: FieldType; options: string };
const field = "rounded-lg border border-default bg-base px-2 py-1 text-xs text-primary";
const blank = (): Draft => ({ name: "", question: "", type: "text", options: "" });
const toDraft = (f: AiField): Draft => ({ id: f.id, name: f.name, question: f.question, type: f.type, options: (f.options ?? []).join(", ") });
const toSend = (d: Draft) => ({ ...(d.id ? { id: d.id } : {}), name: d.name, question: d.question, type: d.type, ...(d.type === "choice" ? { options: d.options.split(",").map((x) => x.trim()).filter(Boolean) } : {}) });

export function AiFieldsEditor({ onSaved }: { onSaved: () => void }) {
  const [drafts, setDrafts] = useState<Draft[] | null>(null);
  const [saved, setSaved] = useState<AiField[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    fetch("/api/coach/remote/ai-fields", { cache: "no-store" })
      .then(async (r) => {
        if (!r.ok) throw new Error(String(r.status));
        const j = (await r.json()) as { available?: boolean; fields: AiField[] | null };
        if (j.available === false) throw new Error("missing");
        setSaved(j.fields ?? []);
        setDrafts(j.fields?.length ? j.fields.map(toDraft) : [blank()]);
      })
      .catch((e) => setErr(e instanceof Error && e.message === "missing" ? "AI fields are waiting on a database update." : "Couldn't load the AI fields."));
  }, []);
  const set = (i: number, patch: Partial<Draft>) => setDrafts((d) => (d ?? []).map((x, k) => (k === i ? { ...x, ...patch } : x)));
  // New fields have no id until the server mints one; number them here so the check doesn't see them as one field.
  let n = 0;
  const check = drafts ? parseFieldList(drafts.map(toSend), () => `new-${n++}`) : null;
  const save = async () => {
    if (!drafts) return;
    setBusy(true);
    setErr(null);
    try {
      const r = await fetch("/api/coach/remote/ai-fields", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ fields: drafts.map(toSend) }) });
      const j = (await r.json().catch(() => ({}))) as { error?: string };
      if (!r.ok) throw new Error(j.error ?? "Couldn't save the AI fields.");
      onSaved();
    } catch (e) {
      setErr(errorText(e, "Couldn't save the AI fields."));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="space-y-2 rounded-xl border border-default bg-surface p-3 text-xs">
      <p className="font-semibold text-primary">Your company&apos;s AI fields</p>
      <p className="text-secondary">
        Questions the AI answers from every deal&apos;s calls — each answer shows the lines it rests on, and the deal&apos;s rep confirms
        it. Up to {MAX_FIELDS}. Renaming a field keeps its answers; changing its type starts it fresh.
      </p>
      {drafts === null ? (
        !err && <p className="text-muted">Loading…</p>
      ) : (
        <div className="space-y-2">
          {drafts.map((d, i) => {
            const was = d.id ? saved.find((s) => s.id === d.id) : undefined;
            return (
              <div key={d.id ?? `new-${i}`} className="space-y-1.5 rounded-lg border border-default p-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <input value={d.name} maxLength={40} placeholder="Budget confirmed" aria-label={`Field ${i + 1} name`} onChange={(e) => set(i, { name: e.currentTarget.value })} className={`${field} w-40`} />
                  <select value={d.type} onChange={(e) => set(i, { type: e.currentTarget.value as FieldType })} aria-label={`Field ${i + 1} type`} className={field}>
                    {FIELD_TYPES.map((t) => <option key={t} value={t}>{TYPE_WORD[t]}</option>)}
                  </select>
                  <button type="button" onClick={() => setDrafts((x) => (x ?? []).filter((_, k) => k !== i))} aria-label={`Remove field ${i + 1}`} className="ml-auto px-1 text-muted hover:text-primary"><Trash2 className="h-3.5 w-3.5" aria-hidden /></button>
                </div>
                <input value={d.question} maxLength={300} placeholder="Has the customer said they have budget for this, and how much?" aria-label={`Field ${i + 1} question`} onChange={(e) => set(i, { question: e.currentTarget.value })} className={`${field} w-full`} />
                {d.type === "choice" && (
                  <input value={d.options} placeholder="Choices, separated by commas: Low, Medium, High" aria-label={`Field ${i + 1} choices`} onChange={(e) => set(i, { options: e.currentTarget.value })} className={`${field} w-full`} />
                )}
                {was && was.type !== d.type && <p className="text-[11px] text-amber-700 dark:text-amber-300">Changing the type starts this field fresh on every deal; its old answers stay on record.</p>}
              </div>
            );
          })}
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={drafts.length >= MAX_FIELDS} onClick={() => setDrafts((x) => [...(x ?? []), blank()])} className="inline-flex items-center gap-1 rounded-lg border border-default px-2 py-1 text-primary disabled:opacity-50"><Plus className="h-3.5 w-3.5" aria-hidden /> Add a field</button>
            <button type="button" disabled={busy || !check?.ok} onClick={() => void save()} className="rounded-lg bg-brand px-3 py-1 font-semibold text-black disabled:opacity-50">Save AI fields</button>
          </div>
          {check && !check.ok && drafts.some((x) => x.name || x.question) && <p className="text-[11px] text-muted">{check.error}</p>}
        </div>
      )}
      {err && <p role="alert" className="text-amber-700 dark:text-amber-300">{err}</p>}
    </div>
  );
}
