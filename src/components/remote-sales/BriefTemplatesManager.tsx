"use client";

import { useCallback, useEffect, useState } from "react";
import { useConfirmDialog } from "@/components/ui/usePromptDialog";
import { BriefTemplatePreview } from "./BriefTemplatePreview";
import { ListChecks, Trash2 } from "lucide-react";
import LoadFailedLine from "@/components/ui/LoadFailedLine";

/**
 * Brief templates for managers (2026-11-26, Gong F13.2; migration 0364): write the questions a call should answer, each
 * with optional instructions; retire one that's no longer wanted. A template never changes — retire it and write a new
 * one — so a stored answer always names the questions it answered. Anyone on the team runs them from a call's page.
 * Renders nothing for someone who can't manage templates.
 * C-AI-03: a question can fetch a tracker instead — its answer is the lines where the tracker was heard, with no AI.
 */
type Sec = { question: string; instructions: string; trackerId?: string };
type Template = { id: string; name: string; sections: Sec[] };
const input = "w-full rounded-lg border border-default bg-base px-2 py-1.5 text-xs text-primary";

export function BriefTemplatesManager() {
  const [confirm, confirmDialog] = useConfirmDialog();
  const [templates, setTemplates] = useState<Template[] | null>(null);
  const [canManage, setCanManage] = useState(false);
  const [failed, setFailed] = useState(false);
  const [editing, setEditing] = useState<{ name: string; sections: Sec[] } | null>(null);
  const [trackers, setTrackers] = useState<Array<{ id: string; name: string }>>([]);
  const [trackersFailed, setTrackersFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/coach/remote/brief-templates");
      if (!r.ok) throw new Error(String(r.status));
      const j = (await r.json()) as { available?: boolean; canManage?: boolean; templates?: Template[] };
      setTemplates(j.available ? (j.templates ?? []) : []);
      setCanManage(j.canManage === true);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  // The company's trackers, for a question that fetches one (C-AI-03). A failed read leaves only written questions.
  useEffect(() => {
    if (!editing || trackers.length || trackersFailed) return;
    let live = true;
    fetch("/api/coach/remote/trackers", { cache: "no-store" })
      .then(async (r) => {
        if (!r.ok) throw new Error(String(r.status));
        const j = (await r.json()) as { available?: boolean; trackers?: Array<{ id: string; name: string; draft?: boolean }> };
        if (j.available === false) return;
        if (!Array.isArray(j.trackers)) throw new Error("shape");
        if (live) setTrackers(j.trackers.filter((t) => !t.draft).map((t) => ({ id: t.id, name: t.name })));
      })
      .catch(() => live && setTrackersFailed(true));
    return () => {
      live = false;
    };
  }, [editing, trackers.length, trackersFailed]);

  if (failed && !templates) return <LoadFailedLine onRetry={() => load()} className="rounded-2xl border border-default bg-surface p-4 text-xs text-muted">Couldn&apos;t load brief templates.</LoadFailedLine>;
  if (!templates || !canManage) return null;
  const send = async (method: string, body: unknown, ok: string) => {
    setBusy(true);
    setMsg(null);
    try {
      const r = await fetch("/api/coach/remote/brief-templates", { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const j = (await r.json().catch(() => ({}))) as { error?: string };
      if (!r.ok) {
        setMsg(j.error ?? "That didn't save.");
        return false;
      }
      setMsg(ok);
      await load();
      return true;
    } catch {
      setMsg("Couldn't reach the server.");
      return false;
    } finally {
      setBusy(false);
    }
  };
  const setSection = (i: number, patch: Partial<Sec>) =>
    editing && setEditing({ ...editing, sections: editing.sections.map((s, k) => (k === i ? { ...s, ...patch } : s)) });

  return (
    <section className="rounded-2xl border border-default bg-surface p-4 space-y-2" aria-label="Brief templates">
      {confirmDialog}
      <div className="flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-1.5 text-sm font-semibold text-primary"><ListChecks className="h-4 w-4 text-brand" aria-hidden /> Brief templates</h2>
        {!editing && (
          <button type="button" onClick={() => setEditing({ name: "", sections: [{ question: "", instructions: "" }] })} className="rounded-lg border border-default px-2 py-1 text-xs text-secondary hover:text-primary">
            New template
          </button>
        )}
      </div>
      <p className="text-[11px] text-muted">Questions anyone on the team can have answered from a call — on the call&apos;s page, under Briefs. Each answer shows the lines it comes from.</p>
      {msg && <p role="status" className="text-xs text-secondary">{msg}</p>}
      {editing && (
        <div className="space-y-2 rounded-xl border border-default p-3" aria-label="New brief template">
          <label className="block text-[11px] text-muted">Name<input value={editing.name} maxLength={60} onChange={(e) => setEditing({ ...editing, name: e.target.value })} className={input} /></label>
          <ol className="space-y-2">
            {editing.sections.map((s, i) => (
              <li key={i} className="space-y-1 rounded-lg border border-default p-2">
                <div className="flex items-center gap-1">
                  <span className="w-5 text-[11px] text-muted">{i + 1}</span>
                  <input aria-label={`Question ${i + 1}`} placeholder="e.g. What budget did they mention?" value={s.question} maxLength={200} onChange={(e) => setSection(i, { question: e.target.value })} className={input} />
                  <button type="button" aria-label={`Remove question ${i + 1}`} disabled={editing.sections.length === 1} onClick={() => setEditing({ ...editing, sections: editing.sections.filter((_, k) => k !== i) })} className="p-1 text-muted disabled:opacity-30"><Trash2 className="h-3.5 w-3.5" /></button>
                </div>
                {!s.trackerId && <input aria-label={`Question ${i + 1} instructions`} placeholder="Instructions (optional), e.g. give a number if they said one" value={s.instructions} maxLength={600} onChange={(e) => setSection(i, { instructions: e.target.value })} className={input} />}
                {trackers.length > 0 && (
                  <label className="flex items-center gap-1 text-[11px] text-muted">
                    Answer from
                    <select
                      aria-label={`Question ${i + 1} answer from`}
                      value={s.trackerId ?? ""}
                      onChange={(e) => {
                        const t = trackers.find((x) => x.id === e.target.value);
                        setSection(i, t ? { trackerId: t.id, instructions: "", question: s.question.trim() ? s.question : `Where did ${t.name} come up?` } : { trackerId: undefined });
                      }}
                      className="rounded-lg border border-default bg-base px-1.5 py-1 text-xs text-primary"
                    >
                      <option value="">The AI reads the call</option>
                      {trackers.map((t) => <option key={t.id} value={t.id}>Tracker: {t.name}</option>)}
                    </select>
                  </label>
                )}
                {s.trackerId && <p className="text-[11px] text-muted">Shows the lines where this tracker was heard on the call — no AI.</p>}
              </li>
            ))}
          </ol>
          {trackersFailed && <p role="alert" className="text-[11px] text-muted">Couldn&apos;t load your trackers, so questions here are answered by the AI for now.</p>}
          {/* C-AI-04: try the questions on a call before saving. */}
          <BriefTemplatePreview sections={editing.sections} />
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={editing.sections.length >= 8} onClick={() => setEditing({ ...editing, sections: [...editing.sections, { question: "", instructions: "" }] })} className="rounded-lg border border-default px-2 py-1 text-xs text-secondary">Add question</button>
            <button
              type="button"
              disabled={busy || !editing.name.trim() || editing.sections.some((s) => !s.question.trim())}
              onClick={async () => {
                if (await send("POST", { name: editing.name, sections: editing.sections }, "Saved. It's under Briefs on every phone and video call's page.")) setEditing(null);
              }}
              className="rounded-lg bg-ember-400 px-3 py-1 text-xs font-semibold text-ink-950 disabled:opacity-60"
            >
              {busy ? "Saving…" : "Save template"}
            </button>
            <button type="button" onClick={() => setEditing(null)} className="rounded-lg px-2 py-1 text-xs text-muted">Cancel</button>
          </div>
        </div>
      )}
      {templates.length === 0 && !editing && <p className="text-xs text-muted">No templates yet.</p>}
      <ul className="space-y-1.5">
        {templates.map((t) => (
          <li key={t.id} className="rounded-lg border border-default p-2 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold text-primary">{t.name}</span>
              <span className="text-muted">{t.sections.length} question{t.sections.length === 1 ? "" : "s"}</span>
              <span className="ml-auto flex gap-2">
                <button type="button" onClick={() => setEditing({ name: t.name, sections: t.sections.map((s) => ({ ...s })) })} className="text-secondary hover:text-primary" title="Start a new template from this one">Copy</button>
                <button type="button" disabled={busy} onClick={async () => { if (await confirm({ title: `Retire “${t.name}”?`, description: "Answers already given keep it; it can't be run again.", confirmLabel: "Retire" })) void send("PATCH", { id: t.id, retire: true }, "Retired."); }} className="text-muted hover:text-primary">Retire</button>
              </span>
            </div>
            <ol className="mt-1 list-decimal pl-5 text-secondary">
              {t.sections.map((s, i) => (
                <li key={i}>{s.question}{s.trackerId ? <span className="text-muted"> · from a tracker</span> : null}</li>
              ))}
            </ol>
          </li>
        ))}
      </ul>
    </section>
  );
}
