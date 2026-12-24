"use client";

import { useEffect, useState } from "react";
import LoadFailedLine from "@/components/ui/LoadFailedLine";
import { BookOpen, ChevronDown } from "lucide-react";
import { promptGroups, type PromptScope } from "@/lib/coach/remote/promptLibrary";

type CompanyPrompt = { id: string; name: string; instruction: string; reference?: { name: string; chars: number } | null };

/**
 * "Prompt library" for an Ask box (2026-11-23, promptLibrary.ts). Collapsed by default; picking a prompt hands its
 * text to the box (onPick) and closes — it is never sent on its own, so the person can edit it and press Ask.
 *
 * Engage E31 (Gong F27.8 skills): the call box also lists "Your company" — the instructions managers saved as on-demand
 * agents (0389), which were written to be asked of calls. Read when the library first opens, through the person's own
 * session (everyone in the company reads them); a failed read says so rather than looking like the company has none.
 * The pipeline box doesn't list them: they were written for a deal's calls, not the pipeline's numbers.
 */
export function PromptLibrary({ scope, onPick }: { scope: PromptScope; onPick: (text: string) => void }) {
  const [open, setOpen] = useState(false);
  const [company, setCompany] = useState<CompanyPrompt[] | "failed" | null>(null);
  const groups = promptGroups(scope);
  useEffect(() => {
    if (!open || scope !== "call" || company !== null) return;
    let live = true;
    fetch("/api/coach/remote/on-demand-agents", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d: { agents?: CompanyPrompt[] }) => live && setCompany(d.agents ?? []))
      .catch(() => live && setCompany("failed"));
    return () => {
      live = false;
    };
  }, [open, scope, company]);
  const pick = (text: string) => {
    onPick(text);
    setOpen(false);
  };
  return (
    <div className="mt-2">
      <button type="button" onClick={() => { if (!open && company === "failed") setCompany(null); setOpen((v) => !v); }} aria-expanded={open} className="inline-flex items-center gap-1 text-[11px] text-secondary hover:text-primary">
        <BookOpen className="h-3.5 w-3.5" aria-hidden /> Prompt library
        <ChevronDown className={`h-3 w-3 transition-transform ${open ? "rotate-180" : ""}`} aria-hidden />
      </button>
      {open && (
        <div className="mt-2 space-y-2 rounded-lg border border-default bg-base p-2">
          {scope === "call" && company !== null && (company === "failed" || company.length > 0) && (
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-wider text-muted">Your company</p>
              {company === "failed" ? (
                // Try again reads once more without closing the library (2026-12-24 sweep).
                <LoadFailedLine onRetry={() => setCompany(null)} className="mt-1 px-1.5 text-xs text-amber-700 dark:text-amber-300">Couldn&apos;t load your company&apos;s prompts.</LoadFailedLine>
              ) : (
                <ul className="mt-1 space-y-0.5">
                  {company.map((p) => (
                    <li key={p.id}>
                      <button type="button" title={p.instruction} onClick={() => pick(p.instruction)} className="w-full rounded px-1.5 py-1 text-left text-xs text-primary hover:bg-surface">
                        {p.name}
                        {/* C-AI-25: picking hands over the words only; the agent's document is read when the agent runs. */}
                        {p.reference && <span className="ml-1 text-[11px] text-muted">(words only — its document, {p.reference.name}, is read when the agent runs)</span>}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
          {groups.map((g) => (
            <div key={g.group}>
              <p className="text-[10px] font-semibold uppercase tracking-wider text-muted">{g.group}</p>
              <ul className="mt-1 space-y-0.5">
                {g.prompts.map((p) => (
                  <li key={p.id}>
                    <button
                      type="button"
                      title={p.text}
                      onClick={() => pick(p.text)}
                      className="w-full rounded px-1.5 py-1 text-left text-xs text-primary hover:bg-surface"
                    >
                      {p.title}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ))}
          <p className="text-[10px] text-muted">Picking one puts it in the box — change it if you like, then press Ask.</p>
          {/* C-AI-58 (Gong's custom-prompt guidance): how to write a good one, in our own words. */}
          <p className="text-[10px] text-muted">Writing your own: say who the answer is for, what to look at, what to give back (a list, five lines, a draft), and what not to add.</p>
        </div>
      )}
    </div>
  );
}
