"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2, Plus } from "lucide-react";
import { EngageBookingLink } from "./EngageBookingLink";
import { sendJson } from "@/lib/http/fetchJson";
import LoadFailedLine from "@/components/ui/LoadFailedLine";
import { collateralLink } from "@/lib/coach/remote/engage/collateral";

/**
 * Engage → Templates (0466; Gong gap C-ENG-18): the email templates and snippets a rep reuses, their own and the
 * company's. Merge fields are filled when a template is used on a step ({first_name} and the rest, the same ones flow
 * steps use); a field with nothing to fill shows as [company] so the gap is seen before sending. Company templates are
 * made and changed by managers. Nothing here is sent.
 *
 * 0475 (C-ENG-53): call scripts live here too — what to say on a call, written for a persona (a role or title). A call
 * step in Today offers the scripts for the contact's role first.
 *
 * 0596 (C-ENAB-43): collateral lives here too — a deck or one-pager as a name, an https link to wherever the company
 * keeps it, and a line on when to send it. An email step in Today adds it to the email as "name: link".
 */
export type Kind = "template" | "snippet" | "script" | "collateral";
export type Template = { id: string; kind: Kind; name: string; subject: string | null; body: string; persona?: string | null; linkUrl?: string | null; isCompany: boolean; mine: boolean; updatedAt: string };
const KINDS = ["template", "snippet", "script", "collateral"] as const;
export const MERGE_FIELDS = [
  ["{first_name}", "First name"], ["{name}", "Full name"], ["{company}", "Company"], ["{deal}", "Deal"], ["{my_name}", "My name"], ["{my_manager}", "My manager"], ["{my_booking_link}", "My booking link"],
] as const;

/**
 * The library, read once per screen; null while loading, "failed" when the FIRST read couldn't be read. A later read
 * that fails keeps the library already shown and sets refreshFailed (cross-exam round 27): after a save with no answer
 * the connection is often still down, and turning the whole editor into "Couldn't load the templates" hid the open draft
 * and the "may have gone through" line, so the person was invited to save it again.
 */
export function useTemplates(): { templates: Template[] | null | "failed"; reload: () => Promise<Template[] | null>; refreshFailed: boolean } {
  const [templates, setTemplates] = useState<Template[] | null | "failed">(null);
  const [refreshFailed, setRefreshFailed] = useState(false);
  // Returns the library it read, or null when the read failed.
  const reload = useCallback(async (): Promise<Template[] | null> => {
    try {
      const r = await fetch("/api/coach/remote/engage/templates", { cache: "no-store" });
      if (!r.ok) throw new Error(String(r.status));
      const j = (await r.json()) as { templates?: unknown };
      if (!Array.isArray(j.templates)) throw new Error("shape");
      setTemplates(j.templates as Template[]);
      setRefreshFailed(false);
      return j.templates as Template[];
    } catch {
      setTemplates((prev) => (Array.isArray(prev) ? prev : "failed"));
      setRefreshFailed(true);
      return null;
    }
  }, []);
  useEffect(() => {
    void reload();
  }, [reload]);
  return { templates, reload, refreshFailed };
}

const field = "rounded-lg border border-default bg-base px-2 py-1 text-xs text-primary";
type Draft = { id?: string; kind: Kind; name: string; subject: string; persona: string; linkUrl: string; body: string; isCompany: boolean };
const KIND_WORDS: Record<Kind, { one: string; many: string }> = {
  template: { one: "template", many: "Templates" },
  snippet: { one: "snippet", many: "Snippets" },
  script: { one: "call script", many: "Call scripts" },
  collateral: { one: "collateral", many: "Collateral" },
};
const blank = (kind: Kind): Draft => ({ kind, name: "", subject: "", persona: "", linkUrl: "", body: "", isCompany: false });

export function EngageTemplates({ isManager }: { isManager: boolean }) {
  const { templates, reload, refreshFailed } = useTemplates();
  const [editing, setEditing] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const bodyRef = useRef<HTMLTextAreaElement>(null);

  const send = async (payload: Record<string, unknown>) => {
    setBusy(true);
    setMsg(null);
    try {
      // sendJson (review 2026-12-20): a dropped connection is a message, not an unhandled rejection that showed nothing.
      const r = await sendJson("/api/coach/remote/engage/templates", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
      const j = r.j as { error?: string };
      if (!r.ok) {
        if (r.unknown) await reload();
        setMsg(j.error ?? "Couldn't save the template.");
        return false;
      }
      await reload();
      return true;
    } finally {
      setBusy(false);
    }
  };
  // A new template whose save got no answer and is not in the library read again (round 36): Save waits while the
  // editor holds what was sent, so one more press cannot make it twice. Kept as what was sent and compared with the
  // editor now, so a change frees it. A change to an existing one is the same change again, so it is not held.
  // Its reason is its own line under Save, driven by the hold (supervisor round 37, broken 1), so another press that
  // clears the error line does not take it away. `read` true: the library was read again and does not show it, and Save
  // reads "Save again anyway"; false: the read failed, and Save waits behind a Try again that only reads (sweep
  // 2026-12-25: the only way out was to change it, and the person may want it as it is). The key holds every field sent,
  // the link included, so correcting only the link is a different save.
  const [unsure, setUnsure] = useState<{ key: string; read: boolean; sent: Draft; before: Set<string> | null } | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const savingRef = useRef(false);
  const draftKey = (d: Draft) => JSON.stringify([d.kind, d.name.trim(), d.subject.trim(), d.persona.trim(), d.linkUrl.trim(), d.body, d.isCompany]);
  const held = editing !== null && !editing.id && unsure?.key === draftKey(editing);
  const shut = held && unsure?.read === false;
  // A new one with this kind, name and text that was not in the library before the press is the one this save made.
  const landed = (read: Template[], sent: Draft, before: Set<string> | null) =>
    !!before && read.some((t) => !before.has(t.id) && t.kind === sent.kind && t.name.trim() === sent.name.trim() && t.body.trim() === sent.body.trim());
  const savedLine = (sent: Draft) => `Saved. The answer was lost on the way back, but the ${KIND_WORDS[sent.kind].one} is in the list.`;
  // Try again on a held save whose read failed: reads the library only, and settles the line.
  const readHeld = async () => {
    const u = unsure;
    if (!u) return;
    const read = await reload();
    if (!read) return;
    if (landed(read, u.sent, u.before)) {
      setUnsure(null);
      setEditing((e) => (e && draftKey(e) === u.key ? null : e));
      return setNote(savedLine(u.sent));
    }
    setUnsure((x) => (x === u ? { ...u, read: true } : x));
  };
  const save = async () => {
    if (!editing || shut || savingRef.current) return;
    const sent = editing;
    const key = draftKey(sent);
    // The templates known before the save; unknown when the library had not loaded, and then nothing counts as landed.
    const before = Array.isArray(templates) ? new Set(templates.map((t) => t.id)) : null;
    const closeSent = () => {
      setUnsure(null);
      setEditing((e) => (e && draftKey(e) === key ? null : e));
    };
    const payload = { action: "save", ...(sent.id ? { id: sent.id } : {}), kind: sent.kind, name: sent.name, ...(sent.kind === "template" ? { subject: sent.subject } : {}), ...(sent.kind === "script" ? { persona: sent.persona } : {}), ...(sent.kind === "collateral" ? { linkUrl: sent.linkUrl.trim() } : {}), body: sent.body, isCompany: sent.isCompany };
    if (sent.id) {
      if (await send(payload)) closeSent();
      return;
    }
    savingRef.current = true;
    setBusy(true);
    setMsg(null);
    setNote(null);
    try {
      const r = await sendJson("/api/coach/remote/engage/templates", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
      // No answer: it may have been saved. The library is read again: a new one with this name and text means it was,
      // and the editor closes; otherwise the editor keeps it and the held line says whether that read worked.
      if (r.unknown) {
        const read = await reload();
        if (read && landed(read, sent, before)) {
          closeSent();
          setNote(savedLine(sent));
          return;
        }
        setUnsure({ key, read: read !== null, sent, before });
        return;
      }
      setUnsure(null);
      if (!r.ok) return setMsg((r.j as { error?: string }).error ?? "Couldn't save the template.");
      closeSent();
      await reload();
    } finally {
      savingRef.current = false;
      setBusy(false);
    }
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
  if (templates === "failed") return <p role="alert" className="text-xs text-secondary">Couldn&apos;t load the templates. <button type="button" onClick={() => void reload()} className="underline">Try again</button></p>;
  const canEdit = (t: Template) => t.mine || (t.isCompany && isManager);

  return (
    <div className="space-y-3">
      <EngageBookingLink />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-secondary">Reusable emails, snippets, call scripts and collateral. Use them on a step in Today; the fields fill in for the person, and collateral adds its link to the email.</p>
        {!editing && (
          <div className="flex gap-2">
            {KINDS.map((k) => (
              <button key={k} type="button" onClick={() => { setEditing(blank(k)); setMsg(null); }} className="inline-flex items-center gap-1 rounded-lg border border-default px-2 py-1 text-xs text-primary"><Plus className="h-3.5 w-3.5" aria-hidden /> New {KIND_WORDS[k].one}</button>
            ))}
          </div>
        )}
      </div>
      {editing && (
        <div className="space-y-2 rounded-xl border border-default bg-surface p-3 text-xs">
          <p className="font-semibold text-primary">{editing.id ? "Edit" : "New"} {KIND_WORDS[editing.kind].one}</p>
          <input value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.currentTarget.value })} maxLength={80} placeholder="Name, e.g. After the demo" aria-label="Template name" className={`${field} w-full`} />
          {editing.kind === "script" && (
            <input value={editing.persona} onChange={(e) => setEditing({ ...editing, persona: e.currentTarget.value })} maxLength={80} placeholder="Who it's for, by role or title, e.g. VP Operations (empty: anyone)" aria-label="Who it's for" className={`${field} w-full`} />
          )}
          {editing.kind === "collateral" && (
            <input type="url" inputMode="url" value={editing.linkUrl} onChange={(e) => setEditing({ ...editing, linkUrl: e.currentTarget.value })} maxLength={2000} placeholder="Link to the deck or one-pager, starting https://" aria-label="Collateral link" className={`${field} w-full`} />
          )}
          {editing.kind === "template" && <input value={editing.subject} onChange={(e) => setEditing({ ...editing, subject: e.currentTarget.value })} maxLength={200} placeholder="Subject" aria-label="Subject" className={`${field} w-full`} />}
          <textarea ref={bodyRef} value={editing.body} onChange={(e) => setEditing({ ...editing, body: e.currentTarget.value })} maxLength={5000} rows={8} placeholder={editing.kind === "script" ? "Opener, questions to ask, answers to the usual objections" : editing.kind === "collateral" ? "What it is, and when to send it" : "Hi {first_name},"} aria-label="Template text" className={`${field} w-full`} />
          {editing.kind !== "collateral" && (
            <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Insert a field">
              <span className="text-muted">Insert:</span>
              {MERGE_FIELDS.map(([f, w]) => <button key={f} type="button" onClick={() => insertField(f)} className="rounded-full border border-default px-2 py-0.5 text-[11px] text-secondary hover:text-primary">{w}</button>)}
            </div>
          )}
          {isManager && !editing.id && (
            <label className="flex items-center gap-2 text-secondary">
              <input type="checkbox" checked={editing.isCompany} onChange={(e) => setEditing({ ...editing, isCompany: e.currentTarget.checked })} /> Share with the whole company
            </label>
          )}
          <p className="text-[10px] text-muted">Templates are reused for many people: keep any one customer&apos;s details out of them.</p>
          <div className="flex gap-2">
            <button type="button" disabled={busy || shut || !editing.name.trim() || !editing.body.trim() || (editing.kind === "collateral" && !editing.linkUrl.trim())} onClick={() => void save()} className="rounded-lg bg-brand px-2 py-1 font-semibold text-black disabled:opacity-50">{busy ? "Saving…" : held && !shut ? "Save again anyway" : "Save"}</button>
            <button type="button" onClick={() => { setEditing(null); setMsg(null); }} className="px-2 text-muted hover:text-primary">Cancel</button>
          </div>
          {held && unsure && !busy && (unsure.read ? (
            <p role="status" className="text-amber-700 dark:text-amber-300">
              {`The server did not answer, and the list below, read again, does not show this ${KIND_WORDS[editing.kind].one}, so it was probably not saved. Press Save again anyway to save it.`}
            </p>
          ) : (
            <LoadFailedLine onRetry={() => readHeld()} className="text-amber-700 dark:text-amber-300">
              {`The server did not answer, so this ${KIND_WORDS[editing.kind].one} may have been saved, and the list could not be read again. Press Try again to read it; Save waits until then, so it is not saved twice.`}
            </LoadFailedLine>
          ))}
        </div>
      )}
      {msg && <p role="alert" className="text-xs text-amber-700 dark:text-amber-300">{msg}</p>}
      {note && <p role="status" className="text-xs text-secondary">{note}</p>}
      {refreshFailed && <LoadFailedLine onRetry={() => reload()} className="text-xs text-amber-700 dark:text-amber-300">The last refresh of the templates did not finish. What is shown is from the last load and may be out of date.</LoadFailedLine>}
      {templates.length === 0 ? (
        <p className="rounded-xl border border-default bg-surface p-4 text-xs text-secondary">No templates yet. Make one for the email you write most, or a call script for the people you call most.</p>
      ) : (
        KINDS.map((k) => {
          const list = templates.filter((t) => t.kind === k);
          return list.length === 0 ? null : (
            <section key={k} aria-label={KIND_WORDS[k].many} className="space-y-1.5">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-muted">{KIND_WORDS[k].many}</p>
              <ul className="space-y-1.5">
                {list.map((t) => (
                  <li key={t.id} className="rounded-xl border border-default bg-surface p-3 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-primary">{t.name}</span>
                      <span className="rounded-full bg-brand/10 px-1.5 py-0.5 text-[10px] text-primary">{t.isCompany ? "Company" : "Mine"}</span>
                      {t.kind === "script" && <span className="text-[11px] text-secondary">For {t.persona ? t.persona : "anyone"}</span>}
                      {canEdit(t) && (
                        <span className="ml-auto flex gap-2">
                          <button type="button" onClick={() => { setEditing({ id: t.id, kind: t.kind, name: t.name, subject: t.subject ?? "", persona: t.persona ?? "", linkUrl: t.linkUrl ?? "", body: t.body, isCompany: t.isCompany }); setMsg(null); }} className="text-[11px] text-secondary hover:text-primary hover:underline">Edit</button>
                          <button type="button" disabled={busy} onClick={() => void send({ action: "remove", id: t.id })} className="text-[11px] text-secondary hover:text-primary hover:underline">Remove</button>
                        </span>
                      )}
                    </div>
                    {t.subject && <p className="mt-1 text-secondary">Subject: {t.subject}</p>}
                    {t.kind === "collateral" && collateralLink(t.linkUrl) && (
                      <a href={collateralLink(t.linkUrl)!} target="_blank" rel="noopener noreferrer" className="mt-1 block truncate text-secondary underline hover:text-primary">{t.linkUrl}</a>
                    )}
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
