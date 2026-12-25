"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, Circle } from "lucide-react";
import LoadFailedLine from "@/components/ui/LoadFailedLine";

/**
 * Gong gap C-DEAL-77 (0482): on a deal, what each gated stage still needs heard on the deal's calls before the deal can
 * move into it. The ticks come from the database's own check — the one that refuses the move — so what this shows and
 * what the stage picker allows never disagree. Hidden when no stage carries a checklist. `version` reloads it after the
 * deal changes (a call linked, a stage moved).
 */
type Item = { id: string; name: string; heard: boolean };
type Gate = { id: string; name: string; items: Item[] };

export function StageChecklist({ dealId, currentStage, version = "" }: { dealId: string; currentStage: string | null; version?: string }) {
  const [stages, setStages] = useState<Gate[] | null>(null);
  const [failed, setFailed] = useState(false);
  // Bumped by Try again: the read runs again.
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    fetch(`/api/coach/remote/prospects/${dealId}/checklist`, { cache: "no-store" })
      .then(async (r) => {
        if (!r.ok) throw new Error(String(r.status));
        const j = (await r.json()) as { stages?: Gate[] };
        if (live) {
          setStages(Array.isArray(j.stages) ? j.stages : []);
          setFailed(false);
        }
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [dealId, version, attempt]);

  if (failed) return <LoadFailedLine onRetry={() => { setFailed(false); setAttempt((n) => n + 1); }} className="text-xs text-amber-700 dark:text-amber-300">Couldn&apos;t load the stage checklist.</LoadFailedLine>;
  if (!stages || !stages.length) return null;
  const here = (currentStage ?? "").trim().toLowerCase();
  return (
    <section aria-label="Stage checklist" className="space-y-2 rounded-xl border border-default bg-surface p-3 text-xs">
      <p className="font-semibold text-primary">Stage checklist</p>
      <p className="text-secondary">What must be heard on this deal&apos;s calls before it can move into each stage.</p>
      <ul className="space-y-2">
        {stages.map((s) => {
          const done = s.items.filter((i) => i.heard).length;
          const inIt = s.name.trim().toLowerCase() === here;
          return (
            <li key={s.id}>
              <p className="text-primary">
                <span className="font-medium">{s.name}</span>{" "}
                <span className="text-muted">
                  · {done} of {s.items.length} heard{inIt ? " · the deal is in this stage" : done === s.items.length ? " · ready" : ""}
                </span>
              </p>
              <ul className="mt-1 flex flex-wrap gap-1.5">
                {s.items.map((i) => (
                  <li key={i.id} className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 ${i.heard ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300" : "bg-base text-secondary"}`}>
                    {i.heard ? <CheckCircle2 className="h-3 w-3" aria-hidden /> : <Circle className="h-3 w-3" aria-hidden />}
                    <span>{i.name}</span>
                    <span className="sr-only">{i.heard ? "heard" : "not heard yet"}</span>
                  </li>
                ))}
              </ul>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
