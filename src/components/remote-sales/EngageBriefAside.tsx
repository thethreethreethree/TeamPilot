"use client";

import { useEffect, useState } from "react";
import LoadFailedLine from "@/components/ui/LoadFailedLine";
import Link from "next/link";
import { Loader2 } from "lucide-react";

/**
 * C-ENG-17 (Gong composer's "Call brief / Next steps" side panel): beside a step's email, what the deal brief says —
 * where the deal stands, the next steps and the risks — so the rep writes from the calls, not from memory. It only READS
 * the stored deal brief (GET …/prospects/:pid/brief, its RLS and hidden-call rules); it never writes one, so opening it
 * costs no AI call. No brief, or one written before the newest call, is said, never shown as a current read.
 */
type Point = { text: string };
type Brief = { standing: string; happened: Point[]; risks: Point[]; next: Point[] };
type State = { status: "loading" } | { status: "failed" } | { status: "none" } | { status: "ok"; brief: Brief; stale: boolean; createdAt: string | null };

export function EngageBriefAside({ prospectId, dealName, onUse }: { prospectId: string; dealName: string | null; onUse?: (text: string) => void }) {
  const [st, setSt] = useState<State>({ status: "loading" });
  // Try again reads once more in place; the link to the deal stays for asking there (2026-12-24 sweep).
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const r = await fetch(`/api/coach/remote/prospects/${encodeURIComponent(prospectId)}/brief`, { cache: "no-store" });
        const j = (await r.json().catch(() => ({}))) as { available?: boolean; brief?: Brief | null; stale?: boolean; createdAt?: string | null };
        if (!live) return;
        if (!r.ok) setSt({ status: "failed" });
        else if (!j.available || !j.brief) setSt({ status: "none" });
        else setSt({ status: "ok", brief: j.brief, stale: !!j.stale, createdAt: j.createdAt ?? null });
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
    <aside aria-label="Call brief" className="mt-2 space-y-2 rounded-lg border border-default bg-base p-2 text-[11px]">
      <p className="font-semibold text-primary">Call brief</p>
      {st.status === "loading" && <p className="inline-flex items-center gap-1 text-muted"><Loader2 className="h-3 w-3 animate-spin" aria-hidden /> Reading the deal brief…</p>}
      {st.status === "failed" && <LoadFailedLine onRetry={() => { setSt({ status: "loading" }); setAttempt((n) => n + 1); }} className="text-amber-700 dark:text-amber-300">Couldn&apos;t read this deal&apos;s brief. Open {dealLink} to see its calls.</LoadFailedLine>}
      {st.status === "none" && <p className="text-muted">No brief on {dealLink} yet. Write one on the deal to see its calls&apos; next steps here.</p>}
      {st.status === "ok" && (
        <>
          {st.stale && <p className="text-amber-700 dark:text-amber-300">Written before the deal&apos;s newest call — refresh it on {dealLink}.</p>}
          {st.brief.standing && <p className="text-secondary">{st.brief.standing}</p>}
          <Section title="Next steps" points={st.brief.next} empty="No next steps were agreed on the calls." onUse={onUse} />
          <Section title="Risks" points={st.brief.risks} empty="No concerns raised on the calls." />
        </>
      )}
    </aside>
  );
}

function Section({ title, points, empty, onUse }: { title: string; points: Point[]; empty: string; onUse?: (text: string) => void }) {
  return (
    <div>
      <p className="font-semibold text-secondary">{title}</p>
      {points.length === 0 ? (
        <p className="text-muted">{empty}</p>
      ) : (
        <ul className="mt-0.5 space-y-1">
          {points.map((p, i) => (
            <li key={i} className="flex items-start justify-between gap-2 text-primary">
              <span>{p.text}</span>
              {onUse && <button type="button" onClick={() => onUse(p.text)} aria-label={`Add to the email: ${p.text}`} className="shrink-0 text-brand hover:underline">Add</button>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
