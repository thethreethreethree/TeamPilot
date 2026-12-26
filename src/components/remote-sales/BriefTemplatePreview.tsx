"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Eye, Loader2 } from "lucide-react";
import { freedRunLine, heldRunLine, usePaidRunHold } from "@/lib/http/usePaidRunHold";
import { stableKey } from "@/lib/http/lostAnswer";
import { UnsavedResult } from "@/components/system/UnsavedResult";

type CallRow = { sessionId: string; repName: string | null; callLabel: string | null; startedAt: string };
type Answer = { question: string; answer: string; seqs: number[] };

/**
 * Gong gap C-AI-04: try an unsaved brief template on one of the calls this manager can open, before saving it. The
 * answers come from the same AI step a saved template runs; nothing is stored. Calls are the newest from call search,
 * which reads through the caller's own access. A preview whose answer was lost, or that the route says is already being
 * written, holds the button for that call and those questions until that run has had time to finish (usePaidRunHold,
 * sweep 2026-12-26): nothing is saved, so one press pays for one preview.
 */
/** The preview route's maxDuration (src/app/api/coach/remote/brief-templates/preview/route.ts). */
const PREVIEW_MAX_S = 60;
const WHAT = "The preview on this call";
export function BriefTemplatePreview({ sections }: { sections: Array<{ question: string; instructions: string }> }) {
  const [calls, setCalls] = useState<CallRow[] | null>(null);
  const [callsFailed, setCallsFailed] = useState(false);
  const [sessionId, setSessionId] = useState("");
  const [answers, setAnswers] = useState<Answer[] | null>(null);
  const [tried, setTried] = useState<string | null>(null);
  // `alert`: a refusal, announced as one; a note that only informs is a status.
  const [note, setNote] = useState<{ text: string; alert: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const previewRun = usePaidRunHold(PREVIEW_MAX_S, "brief-template-preview");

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
  // The run this button would pay for: the call and the questions as they stand (the route's claim is keyed the same way).
  const runKey = `${sessionId}:${stableKey(sections)}`;
  const hold = previewRun.holds[runKey];
  const run = async () => {
    setBusy(true);
    setNote(null);
    setAnswers(null);
    const sent = sessionId;
    try {
      const out = await previewRun.send<{ answers?: Answer[] | null; suppressed?: boolean; error?: string }>(runKey, () =>
        fetch("/api/coach/remote/brief-templates/preview", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sessionId: sent, sections }) }));
      if (out.kind === "held" || out.kind === "skipped") return;
      if (out.kind === "refused") return setNote({ text: out.body?.error ?? "Couldn't preview it — try again.", alert: true });
      if (out.body.suppressed) return setNote({ text: "The coach isn't answering on this account right now, so there's nothing to preview.", alert: false });
      setAnswers(out.body.answers ?? []);
      setTried(sent);
    } finally {
      setBusy(false);
    }
  };

  const label = (c: CallRow) => `${new Date(c.startedAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })} · ${c.callLabel || "Call"}${c.repName ? ` · ${c.repName}` : ""}`;

  return (
    <div className="space-y-2 rounded-lg border border-dashed border-default p-2" aria-label="Preview the template">
      {/* Cross-exam round 59: a preview's answers are stored nowhere, so a reload loses them; marked while shown. */}
      <UnsavedResult shown={!!answers && answers.length > 0} />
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
          <button type="button" disabled={busy || !ready || !sessionId || Boolean(hold)} onClick={() => void run()} className="inline-flex items-center gap-1 rounded-lg border border-default px-2 py-1 text-xs text-primary disabled:opacity-50">
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <Eye className="h-3.5 w-3.5" aria-hidden />} {busy ? "Trying…" : "Try it on this call"}
          </button>
        </div>
      )}
      {note && <p role={note.alert ? "alert" : "status"} className="text-xs text-amber-700 dark:text-amber-300">{note.text}</p>}
      {hold && !busy && <p role="status" className="text-xs text-amber-700 dark:text-amber-300">{heldRunLine(hold, WHAT)}</p>}
      {previewRun.freed === runKey && !hold && !busy && <p role="alert" className="text-xs text-amber-700 dark:text-amber-300">{freedRunLine(WHAT)}</p>}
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
