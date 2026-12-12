"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2, Plus } from "lucide-react";

/**
 * Engage → Templates (0466; Gong gap C-ENG-18): the email templates and snippets a rep reuses, their own and the
 * company's. Merge fields are filled when a template is used on a step ({first_name} and the rest, the same ones flow
 * steps use); a field with nothing to fill shows as [company] so the gap is seen before sending. Company templates are
 * made and changed by managers. Nothing here is sent.
 */
export type Template = { id: string; kind: "template" | "snippet"; name: string; subject: string | null; body: string; isCompany: boolean; mine: boolean; updatedAt: string };
export const MERGE_FIELDS = [
  ["{first_name}", "First name"], ["{name}", "Full name"], ["{company}", "Company"], ["{deal}", "Deal"], ["{my_name}", "My name"], ["{my_manager}", "My manager"],
] as const;

/** The library, read once per screen; null while loading, "failed" when it couldn't be read. */
export function useTemplates(): { templates: Template[] | null | "failed"; reload: () => Promise<void> } {
  const [templates, setTemplates] = useState<Template[] | null | "failed">(null);
  const reload = useCallback(async () => {
    try {
      const r = await fetch("/api/coach/remote/engage/templates", { cache: "no-store" });
      if (!r.ok) throw new Error(String(r.status));
      const j = (await r.json()) as { templates?: unknown };
      if (!Array.isArray(j.templates)) throw new Error("shape");
      setTemplates(j.templates as Template[]);
    } catch {
      setTemplates("failed");
    }
  }, []);
  useEffect(() => {
    void reload();
  }, [reload]);
  return { templates, reload };
}

const field = "rounded-lg border border-default bg-base px-2 py-1 text-xs text-primary";
type Draft = { id?: string; kind: "template" | "snippet"; name: string; subject: string; body: string; isCompany: boolean };

export function EngageTemplates({ isManager }: { isManager: boolean }) {
  const { templates, reload } = useTemplates();
  const [editing, setEditing] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const bodyRef = useRef<HTMLTextAreaElement>(null);

  const send = async (payload: Record<string, unknown>) => {
    setBusy(true);
    setMsg(null);
    try {
      const r = await fetch("/api/coach/remote/engage/templates", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
      const j = (await r.json().catch(() => ({}))) as { error?: string };
      if (!r.ok) {
        setMsg(j.error ?? "Couldn't save the template.");
        return false;
      }
      await reload();
      return true;
    } finally {
      setBusy(false);
    }
  };
  const save = async () => {
    if (!editing) return;
    const ok = await send({ action: "save", ...(editing.id ? { id: editing.id } : {}), kind: editing.kind, name: editing.name, ...(editing.kind === "template" ? { subject: editing.subject } : {}), body: editing.body, isCompany: editing.isCompany });
    if (ok) setEditing(null);
  };
  // Puts a merge field where the cursor is in the body.
  const insertField = (f: string) => {
    if (!editing) return;
    const el = bodyRef.current;
    const at = el ? el.selectionStart : editing.body.length;
    const body = editing.body.slice(0, at) + f + editing.body.slice(at);
    setEditing({ ...editing, body });
  };

  if (templates === null) return <p className="flex items-center gap-2 text-xs text-muted"><Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> Loading templates…</p>;
  if (templates === "failed") return <p className="text-xs text-secondary">Couldn&apos;t load the templates. <button type="button" onClick={() => void reload()} className="underline">Try again</button></p>;
  const canEdit = (t: Template) => t.mine || (t.isCompany && isManager);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-secondary">Reusable emails and snippets. Use them on an email step in Today; the fields fill in for the person.</p>
        {!editing && (
          <div className="flex gap-2">
            <button type="button" onClick={() => { setEditing({ kind: "template", name: "", subject: "", body: "", isCompany: false }); setMsg(null); }} className="inline-flex items-center gap-1 rounded-lg border border-default px-2 py-1 text-xs text-primary"><Plus className="h-3.5 w-3.5" aria-hidden /> New template</button>
            <button type="button" onClick={() => { setEditing({ kind: "snippet", name: "", subject: "", body: "", isCompany: false }); setMsg(null); }} className="inline-flex items-center gap-1 rounded-lg border border-default px-2 py-1 text-xs text-primary"><Plus className="h-3.5 w-3.5" aria-hidden /> New snippet</button>
          </div>
        )}
      </div>
      {editing && (
        <div className="space-y-2 rounded-xl border border-default bg-surface p-3 text-xs">
          <p className="font-semibold text-primary">{editing.id ? "Edit" : "New"} {editing.kind}</p>
          <input value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.currentTarget.value })} maxLength={80} placeholder="Name, e.g. After the demo" aria-label="Template name" className={`${field} w-full`} />
          {editing.kind === "template" && <input value={editing.subject} onChange={(e) => setEditing({ ...editing, subject: e.currentTarget.value })} maxLength={200} placeholder="Subject" aria-label="Subject" className={`${field} w-full`} />}
          <textarea ref={bodyRef} value={editing.body} onChange={(e) => setEditing({ ...editing, body: e.currentTarget.value })} maxLength={5000} rows={8} placeholder="Hi {first_name}," aria-label="Template text" className={`${field} w-full`} />
          <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Insert a field">
            <span className="text-muted">Insert:</span>
            {MERGE_FIELDS.map(([f, w]) => <button key={f} type="button" onClick={() => insertField(f)} className="rounded-full border border-default px-2 py-0.5 text-[11px] text-secondary hover:text-primary">{w}</button>)}
          </div>
          {isManager && !editing.id && (
            <label className="flex items-center gap-2 text-secondary">
              <input type="checkbox" checked={editing.isCompany} onChange={(e) => setEditing({ ...editing, isCompany: e.currentTarget.checked })} /> Share with the whole company
            </label>
          )}
          <p className="text-[10px] text-muted">Templates are reused for many people: keep any one customer&apos;s details out of them.</p>
          <div className="flex gap-2">
            <button type="button" disabled={busy || !editing.name.trim() || !editing.body.trim()} onClick={() => void save()} className="rounded-lg bg-brand px-2 py-1 font-semibold text-black disabled:opacity-50">{busy ? "Saving…" : "Save"}</button>
            <button type="button" onClick={() => { setEditing(null); setMsg(null); }} className="px-2 text-muted hover:text-primary">Cancel</button>
          </div>
        </div>
      )}
      {msg && <p role="alert" className="text-xs text-amber-700 dark:text-amber-300">{msg}</p>}
      {templates.length === 0 ? (
        <p className="rounded-xl border border-default bg-surface p-4 text-xs text-secondary">No templates yet. Make one for the email you write most.</p>
      ) : (
        (["template", "snippet"] as const).map((k) => {
          const list = templates.filter((t) => t.kind === k);
          return list.length === 0 ? null : (
            <section key={k} aria-label={k === "template" ? "Templates" : "Snippets"} className="space-y-1.5">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-muted">{k === "template" ? "Templates" : "Snippets"}</p>
              <ul className="space-y-1.5">
                {list.map((t) => (
                  <li key={t.id} className="rounded-xl border border-default bg-surface p-3 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-primary">{t.name}</span>
                      <span className="rounded-full bg-brand/10 px-1.5 py-0.5 text-[10px] text-primary">{t.isCompany ? "Company" : "Mine"}</span>
                      {canEdit(t) && (
                        <span className="ml-auto flex gap-2">
                          <button type="button" onClick={() => { setEditing({ id: t.id, kind: t.kind, name: t.name, subject: t.subject ?? "", body: t.body, isCompany: t.isCompany }); setMsg(null); }} className="text-[11px] text-secondary hover:text-primary hover:underline">Edit</button>
                          <button type="button" disabled={busy} onClick={() => void send({ action: "remove", id: t.id })} className="text-[11px] text-secondary hover:text-primary hover:underline">Remove</button>
                        </span>
                      )}
                    </div>
                    {t.subject && <p className="mt-1 text-secondary">Subject: {t.subject}</p>}
                    <p className="mt-1 line-clamp-3 whitespace-pre-wrap text-muted">{t.body}</p>
                  </li>
                ))}
              </ul>
            </section>
          );
        })
      )}
    </div>
  );
}
