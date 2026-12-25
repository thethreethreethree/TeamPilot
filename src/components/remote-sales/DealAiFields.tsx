"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { CheckCircle2, Loader2, Sparkles } from "lucide-react";
import { valueWord, type AiField, type FieldValue, type FieldView } from "@/lib/coach/remote/revenue/aiFields";
import type { NoteState } from "@/lib/coach/remote/revenue/playbook";
import { errorText } from "@/lib/http/errorText";
import LoadFailedLine from "@/components/ui/LoadFailedLine";

/**
 * A deal's AI fields (0470; Gong gap C-AI-09), in the deal panel under the playbook. One row per field the company set
 * up: the value a person set (or the AI's answer, marked as found on the calls), and its state in words. Open a row to
 * see the lines the AI's answer rests on, use it or set your own value, and — the deal's rep or their manager —
 * validate it. "Fill from calls" reads the deal's latest calls; an answer never replaces a value a person set.
 */
const STATE_WORD: Record<NoteState, string> = { empty: "nothing yet", ai_found: "found on the calls", noted: "set", validated: "validated" };
const mmss = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.floor((ms % 60000) / 1000)).padStart(2, "0")}`;
const field = "rounded-lg border border-default bg-base px-2 py-1 text-xs text-primary";

/** The editor's draft for a value: what the input shows, as a string. */
function draftOf(v: FieldValue | null): string {
  if (!v) return "";
  if ("yes" in v) return v.yes ? "yes" : "no";
  if ("number" in v) return String(v.number);
  return valueWord(v);
}

export function DealAiFields({ dealId }: { dealId: string }) {
  const [data, setData] = useState<{ available: boolean; fields: AiField[] | null; values: FieldView[]; canValidate?: boolean } | null>(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    setFailed(false);
    try {
      const r = await fetch(`/api/coach/remote/prospects/${dealId}/ai-fields`, { cache: "no-store" });
      if (!r.ok) throw new Error(String(r.status));
      setData(await r.json());
    } catch {
      setFailed(true);
    }
  }, [dealId]);
  useEffect(() => {
    void load();
  }, [load]);

  const post = async (body: Record<string, unknown>) => {
    setBusy(true);
    setMsg(null);
    try {
      const r = await fetch(`/api/coach/remote/prospects/${dealId}/ai-fields`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const j = (await r.json().catch(() => ({}))) as { error?: string; found?: number; of?: number; calls?: number; changed?: boolean };
      // Changed since it was opened: read the fields again here and say so, rather than asking for a page refresh.
      if (j.changed) {
        await load();
        setMsg("That field changed since you opened it. What it holds now is shown.");
        return false;
      }
      if (!r.ok) throw new Error(j.error ?? "Couldn't save that.");
      if (body.action === "fill") setMsg(`Read ${j.calls} call${j.calls === 1 ? "" : "s"}: answers for ${j.found} of ${j.of} fields.`);
      await load();
      return true;
    } catch (e) {
      setMsg(errorText(e, "Couldn't save that."));
      return false;
    } finally {
      setBusy(false);
    }
  };

  if (failed) return <LoadFailedLine onRetry={() => load()}>Couldn&apos;t load this deal&apos;s AI fields.</LoadFailedLine>;
  if (!data || !data.available) return null;
  if (!data.fields) {
    return (
      <div>
        <p className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-muted">AI fields</p>
        <p className="text-xs text-secondary">Your company hasn&apos;t set up AI fields yet. A manager can add questions the AI answers from every deal&apos;s calls on the Board, under AI fields.</p>
      </div>
    );
  }
  const send = (f: AiField, raw: string) => post({ action: "write", fieldId: f.id, value: f.type === "number" ? Number(raw) : f.type === "yes_no" ? raw === "yes" : raw });
  return (
    <div>
      <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-muted">AI fields</p>
        <button type="button" disabled={busy} onClick={() => void post({ action: "fill" })} className="inline-flex items-center gap-1 rounded-lg border border-default px-2 py-1 text-[11px] text-primary disabled:opacity-50">
          {busy ? <Loader2 className="h-3 w-3 animate-spin" aria-hidden /> : <Sparkles className="h-3 w-3 text-brand" aria-hidden />} Fill from calls
        </button>
      </div>
      <ul className="divide-y divide-default rounded-lg border border-default text-xs">
        {data.fields.map((f) => {
          const v = data.values.find((x) => x.fieldId === f.id) ?? { fieldId: f.id, state: "empty" as NoteState, value: null, ai: null, validatedBy: null, at: null };
          const shown = v.value ?? v.ai?.value ?? null;
          const isOpen = open === f.id;
          const canSave = draft.trim() !== "" && draft.trim() !== draftOf(v.value) && (f.type !== "number" || Number.isFinite(Number(draft)));
          return (
            <li key={f.id} className="p-2">
              <button type="button" aria-expanded={isOpen} onClick={() => { setOpen(isOpen ? null : f.id); setDraft(draftOf(v.value ?? v.ai?.value ?? null)); setMsg(null); }} className="flex w-full items-start justify-between gap-2 text-left">
                <span className="font-semibold text-primary">{f.name}</span>
                <span className="flex items-center gap-1 text-right">
                  <span className={v.value ? "text-primary" : v.ai ? "italic text-secondary" : "text-muted"}>{shown ? valueWord(shown) : "—"}</span>
                  {v.state === "validated" && <CheckCircle2 className="h-3 w-3 text-brand" aria-label="validated" />}
                  {v.state === "ai_found" && <span className="text-[10px] text-muted">(from the calls)</span>}
                  {v.offList && <span className="text-[10px] text-muted">(no longer a choice)</span>}
                </span>
              </button>
              {isOpen && (
                <div className="mt-2 space-y-2">
                  <p className="text-secondary">{f.question}</p>
                  {v.ai && (
                    <div className="rounded-md bg-base p-2">
                      <p className="text-[11px] font-semibold text-muted">From the calls</p>
                      <p className="text-primary">{valueWord(v.ai.value)}</p>
                      <p className="mt-1 flex flex-wrap gap-1.5">
                        {v.ai.cites.map((c) => (
                          <Link key={`${c.sessionId}-${c.seq}`} href={`/dashboard/remote-sales/calls/${c.sessionId}${c.atMs != null ? `?t=${Math.floor(c.atMs / 1000)}` : ""}`} className="text-[11px] text-primary underline-offset-2 hover:underline">
                            line {c.seq}{c.atMs != null ? ` · ${mmss(c.atMs)}` : ""}
                          </Link>
                        ))}
                      </p>
                    </div>
                  )}
                  <div className="flex flex-wrap items-center gap-2">
                    {f.type === "text" ? (
                      <textarea value={draft} onChange={(e) => setDraft(e.currentTarget.value)} maxLength={500} rows={2} aria-label={`Value for ${f.name}`} className={`${field} w-full`} />
                    ) : f.type === "yes_no" ? (
                      <select value={draft} onChange={(e) => setDraft(e.currentTarget.value)} aria-label={`Value for ${f.name}`} className={field}>
                        <option value="">—</option>
                        <option value="yes">Yes</option>
                        <option value="no">No</option>
                      </select>
                    ) : f.type === "choice" ? (
                      <select value={draft} onChange={(e) => setDraft(e.currentTarget.value)} aria-label={`Value for ${f.name}`} className={field}>
                        <option value="">—</option>
                        {(f.options ?? []).map((o) => <option key={o} value={o}>{o}</option>)}
                      </select>
                    ) : (
                      <input type={f.type === "date" ? "date" : "number"} value={draft} onChange={(e) => setDraft(e.currentTarget.value)} aria-label={`Value for ${f.name}`} className={field} />
                    )}
                    <button type="button" disabled={busy || !canSave} onClick={() => void send(f, draft.trim())} className="rounded-lg border border-default px-2 py-1 text-primary disabled:opacity-50">Save value</button>
                    {data.canValidate && v.state === "noted" && (
                      <button type="button" disabled={busy} onClick={() => void post({ action: "validate", fieldId: f.id })} className="rounded-lg bg-brand px-2 py-1 font-semibold text-black disabled:opacity-50">Validate</button>
                    )}
                    {v.state !== "empty" && (
                      <button type="button" disabled={busy} onClick={() => void post({ action: "clear", fieldId: f.id })} className="px-1 text-muted hover:text-primary">Clear</button>
                    )}
                    <span className="text-[11px] text-muted">{STATE_WORD[v.state]}</span>
                  </div>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {msg && <p role="status" className="mt-1 text-xs text-secondary">{msg}</p>}
    </div>
  );
}
