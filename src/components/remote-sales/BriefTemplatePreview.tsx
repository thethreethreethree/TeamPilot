"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Eye, Loader2 } from "lucide-react";
import { errorText } from "@/lib/http/errorText";

type CallRow = { sessionId: string; repName: string | null; callLabel: string | null; startedAt: string };
type Answer = { question: string; answer: string; seqs: number[] };

/**
 * Gong gap C-AI-04: try an unsaved brief template on one of the calls this manager can open, before saving it. The
 * answers come from the same AI step a saved template runs; nothing is stored. Calls are the newest from call search,
 * which reads through the caller's own access.
 */
export function BriefTemplatePreview({ sections }: { sections: Array<{ question: string; instructions: string }> }) {
  const [calls, setCalls] = useState<CallRow[] | null>(null);
  const [callsFailed, setCallsFailed] = useState(false);
  const [sessionId, setSessionId] = useState("");
  const [answers, setAnswers] = useState<Answer[] | null>(null);
  const [tried, setTried] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    fetch("/api/coach/remote/search", { cache: "no-store" })
      .then(async (r) => {
        if (!r.ok) throw new Error(String(r.status));
        const j = (await r.json()) as { rows?: CallRow[] };
        if (!live) return;
        const rows = (j.rows ?? []).slice(0, 20);
        setCalls(rows);
        setSessionId(rows[0]?.sessionId ?? "");
      })
      .catch(() => live && setCallsFailed(true));
    return () => {
      live = false;
    };
  }, []);

  const ready = sections.length > 0 && sections.every((s) => s.question.trim());
  const run = async () => {
    setBusy(true);
    setNote(null);
    setAnswers(null);
    try {
      const r = await fetch("/api/coach/remote/brief-templates/preview", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sessionId, sections }) });
      const j = (await r.json().catch(() => ({}))) as { answers?: Answer[] | null; suppressed?: boolean; error?: string };
      if (!r.ok) throw new Error(j.error ?? "Couldn't preview it — try again.");
      if (j.suppressed) {
        setNote("The coach isn't answering on this account right now, so there's nothing to preview.");
        return;
      }
      setAnswers(j.answers ?? []);
      setTried(sessionId);
    } catch (e) {
      setNote(errorText(e, "Couldn't preview it — try again."));
    } finally {
      setBusy(false);
    }
  };

  const label = (c: CallRow) => `${new Date(c.startedAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })} · ${c.callLabel || "Call"}${c.repName ? ` · ${c.repName}` : ""}`;

  return (
    <div className="space-y-2 rounded-lg border border-dashed border-default p-2" aria-label="Preview the template">
      <p className="text-[11px] text-muted">Try it on a call before you save it — nothing is stored.</p>
      {callsFailed ? (
        <p role="alert" className="text-xs text-secondary">Couldn&apos;t load your calls to try it on.</p>
      ) : calls === null ? (
        <p className="text-xs text-muted">Loading your calls…</p>
      ) : calls.length === 0 ? (
        <p className="text-xs text-secondary">No phone or video calls yet to try it on.</p>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <select value={sessionId} onChange={(e) => setSessionId(e.currentTarget.value)} aria-label="Call to try it on" className="min-w-0 flex-1 rounded-lg border border-default bg-surface px-2 py-1 text-xs text-primary">
            {calls.map((c) => <option key={c.sessionId} value={c.sessionId}>{label(c)}</option>)}
          </select>
          <button type="button" disabled={busy || !ready || !sessionId} onClick={() => void run()} className="inline-flex items-center gap-1 rounded-lg border border-default px-2 py-1 text-xs text-primary disabled:opacity-50">
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <Eye className="h-3.5 w-3.5" aria-hidden />} {busy ? "Trying…" : "Try it on this call"}
          </button>
        </div>
      )}
      {note && <p role="status" className="text-xs text-amber-700 dark:text-amber-300">{note}</p>}
      {answers && (
        <div className="space-y-1.5">
          <ol className="space-y-1.5">
            {answers.map((a, i) => (
              <li key={i} className="text-xs">
                <p className="font-semibold text-primary">{a.question}</p>
                <p className="text-secondary">{a.answer}</p>
                {a.seqs.length > 0 && <p className="text-[10px] text-muted">From line{a.seqs.length === 1 ? "" : "s"} {a.seqs.join(", ")}</p>}
              </li>
            ))}
          </ol>
          {tried && <Link href={`/dashboard/remote-sales/calls/${tried}`} className="text-[11px] text-brand underline-offset-2 hover:underline">Open the call</Link>}
        </div>
      )}
    </div>
  );
}
