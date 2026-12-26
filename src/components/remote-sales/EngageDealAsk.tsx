"use client";

import { useEffect, useState } from "react";
import LoadFailedLine from "@/components/ui/LoadFailedLine";
import Link from "next/link";
import { Loader2 } from "lucide-react";
import { AskCalls } from "./AskCalls";
import { AskRecord } from "./AskRecord";

/**
 * C-ENG-47 (Gong Engage: the AI Assistant inside the seller's workspace): beside a step, Ask Coach about this step's
 * deal — its calls and its record, with your own notes — without leaving Engage. The same Ask box as the deal page
 * (AskCalls with dealId: every call opened as the asker, answers cite the lines they rest on). The deal's calls are read
 * only when it is opened (GET …/prospects/:pid, its RLS); a deal with no calls is asked about from its record alone
 * (AskRecord, C-AI-36, 2026-12-26).
 */
export const ENGAGE_ASK_STARTERS = ["What should this message say, from our calls?", "What did we promise to do?", "What did they push back on?"];
type Call = { id: string; label: string | null; startedAt: string };
type State = { status: "loading" } | { status: "failed" } | { status: "ok"; calls: Call[] };

const shortDate = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });

export function EngageDealAsk({ prospectId, dealName }: { prospectId: string; dealName: string | null }) {
  const [st, setSt] = useState<State>({ status: "loading" });
  // Try again reads once more in place; the link to the deal stays for asking there (2026-12-24 sweep).
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const r = await fetch(`/api/coach/remote/prospects/${encodeURIComponent(prospectId)}`, { cache: "no-store" });
        const j = (await r.json().catch(() => ({}))) as { calls?: Call[] };
        if (!live) return;
        setSt(r.ok && Array.isArray(j.calls) ? { status: "ok", calls: j.calls } : { status: "failed" });
      } catch {
        if (live) setSt({ status: "failed" });
      }
    })();
    return () => {
      live = false;
    };
  }, [prospectId, attempt]);
  const dealLink = <Link href={`/dashboard/remote-sales/pipeline?p=${prospectId}`} className="text-brand hover:underline">{dealName ?? "the deal"}</Link>;
  return (
    <aside aria-label="Ask about this deal" className="mt-2 space-y-1 text-[11px]">
      {st.status === "loading" && <p className="inline-flex items-center gap-1 text-muted"><Loader2 className="h-3 w-3 animate-spin" aria-hidden /> Reading the deal&apos;s calls…</p>}
      {st.status === "failed" && <LoadFailedLine onRetry={() => { setSt({ status: "loading" }); setAttempt((n) => n + 1); }} className="text-amber-700 dark:text-amber-300">Couldn&apos;t read this deal&apos;s calls. Open {dealLink} to ask there.</LoadFailedLine>}
      {st.status === "ok" && st.calls.length === 0 && <AskRecord subject={{ kind: "deal", id: prospectId, name: dealName ?? "this deal" }} />}
      {st.status === "ok" && st.calls.length > 0 && (
        <AskCalls
          title={`Ask about ${dealName ?? "this deal"}`}
          calls={st.calls.map((c) => ({ sessionId: c.id, label: `${shortDate(c.startedAt)}${c.label ? ` · ${c.label}` : ""}`, at: c.startedAt }))}
          starters={ENGAGE_ASK_STARTERS}
          onDemand
          dealId={prospectId}
        />
      )}
    </aside>
  );
}
