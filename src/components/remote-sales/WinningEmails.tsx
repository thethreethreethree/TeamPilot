"use client";

import { useEffect, useState } from "react";
import LoadFailedLine from "@/components/ui/LoadFailedLine";
import { Trophy } from "lucide-react";
import type { WinningEmail } from "@/lib/coach/remote/engage/winningEmails";

/**
 * Emails that worked (Gong gap C-ENG-48), under an email step in the flow editor: the team's own flow emails that drew
 * replies and went on to won deals (winningEmails.ts). Collapsed until opened; read once when first opened. "Use this"
 * copies the subject and text into the step for the person to edit — nothing is saved until they save the flow.
 */
type Data = { emails: WinningEmail[]; considered: number; days: number; minSent: number };
let cached: Promise<Data> | null = null;
const load = () =>
  (cached ??= fetch("/api/coach/remote/engage/winning-emails", { cache: "no-store" }).then(async (r) => {
    if (!r.ok) throw new Error(String(r.status));
    const j = (await r.json()) as Data;
    if (!Array.isArray(j?.emails)) throw new Error("shape");
    return j;
  }).catch((e) => {
    cached = null;
    throw e;
  }));
/** Tests only. */
export const resetWinningEmails = () => {
  cached = null;
};

export function WinningEmails({ onUse }: { onUse: (e: { title: string; body: string }) => void }) {
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<Data | null>(null);
  const [failed, setFailed] = useState(false);
  // Try again reads once more without closing the list (2026-12-24 sweep: the line said to close and open it).
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!open || data) return;
    let live = true;
    setFailed(false);
    load().then((d) => live && setData(d), () => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [open, data, attempt]);
  return (
    <div>
      <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)} className="inline-flex items-center gap-1 text-[11px] text-secondary hover:text-primary">
        <Trophy className="h-3.5 w-3.5 text-brand" aria-hidden /> Emails that worked
      </button>
      {open && (
        <div className="mt-1 space-y-1.5 rounded-lg border border-default bg-base p-2">
          {failed ? (
            <LoadFailedLine onRetry={() => setAttempt((n) => n + 1)} className="text-[11px] text-secondary">Couldn&apos;t read which emails worked.</LoadFailedLine>
          ) : !data ? (
            <p className="text-[11px] text-muted">Reading your flows…</p>
          ) : data.emails.length === 0 ? (
            <p className="text-[11px] text-secondary">No flow email has been sent {data.minSent} times with a reply or a won deal after it in the last year yet.</p>
          ) : (
            <ul className="space-y-1.5">
              {data.emails.map((e) => (
                <li key={`${e.flowId}-${e.stepIndex}`} className="rounded border border-default p-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-primary">{e.title}</span>
                    <span className="text-[10px] text-muted">{e.flowName}, step {e.stepIndex + 1}</span>
                    <button type="button" onClick={() => { onUse({ title: e.title, body: e.body }); setOpen(false); }} className="ml-auto rounded border border-default px-1.5 py-0.5 text-[11px] text-primary hover:border-brand/60">Use this</button>
                  </div>
                  <p className="text-[11px] tabular-nums text-secondary">
                    Sent {e.sent} times · {e.replied} replied · {e.won} deal{e.won === 1 ? "" : "s"} won after it
                  </p>
                  {e.body && <p className="mt-0.5 line-clamp-3 whitespace-pre-wrap text-[11px] text-muted">{e.body}</p>}
                </li>
              ))}
            </ul>
          )}
          {data && data.emails.length > 0 && <p className="text-[10px] text-muted">From your flows in the last {Math.round(data.days / 30)} months, sent at least {data.minSent} times. A won deal had other touches too — this shows what came after the email, not that it alone won.</p>}
        </div>
      )}
    </div>
  );
}
