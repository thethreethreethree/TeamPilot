"use client";

/**
 * C-ENAB-17: a practice of an assigned scenario, graded item by item on the rubric items the scenario trains (the same
 * items a real call is scored on). "3 of 4 hit" counts only hits; a partial is shown as partial; an item the review did
 * not grade says so rather than counting as missed.
 */
export type PracticeCriterion = { id: string; label: string; grade: "hit" | "partial" | "missed" | "not_graded"; evidence: string };

const GRADE: Record<PracticeCriterion["grade"], { text: string; cls: string }> = {
  hit: { text: "Hit", cls: "text-emerald-700 dark:text-emerald-400" },
  partial: { text: "Partly", cls: "text-amber-700 dark:text-amber-400" },
  missed: { text: "Missed", cls: "text-red-700 dark:text-red-400" },
  not_graded: { text: "Not graded", cls: "text-muted" },
};

export function PracticeCriteriaCard({ criteria }: { criteria: PracticeCriterion[] }) {
  if (!criteria.length) return null;
  const graded = criteria.filter((c) => c.grade !== "not_graded");
  const hits = criteria.filter((c) => c.grade === "hit").length;
  return (
    <section aria-label="Rubric items" className="rounded-2xl border border-default bg-surface p-4">
      <p className="text-[10px] uppercase tracking-wide text-muted">Rubric items this practice trains</p>
      <p className="mt-0.5 text-sm font-medium text-primary">
        {graded.length ? `${hits} of ${graded.length} hit` : "These items weren't graded this time. Try the review again."}
      </p>
      <ol className="mt-2 space-y-1.5">
        {criteria.map((c, i) => (
          <li key={c.id} className="text-xs leading-snug">
            <span className="text-muted">{i + 1}. </span>
            <span className="text-primary">{c.label}</span> <span className={`font-semibold ${GRADE[c.grade].cls}`}>{GRADE[c.grade].text}</span>
            {c.evidence && <span className="block pl-3 text-secondary">&ldquo;{c.evidence}&rdquo;</span>}
          </li>
        ))}
      </ol>
    </section>
  );
}

/**
 * 0549: in the manager's Assigned practice table, the item grades the rep's latest graded attempt kept. Collapsed by
 * default to one line ("Items: 2 of 3 hit"); opening it lists each item. Nothing when no attempt kept any grades.
 */
export function AttemptItems({ attempts }: { attempts?: Array<{ criteria?: Array<Omit<PracticeCriterion, "evidence">> }> }) {
  const list = attempts ?? [];
  // Attempts come oldest first. The newest attempt that kept grades; when a newer one kept none (its scenario trained
  // no items then), the grades are said to be from an earlier attempt, never passed off as the latest.
  let at = -1;
  for (let i = list.length - 1; i >= 0; i--) if (list[i]?.criteria?.length) { at = i; break; }
  if (at < 0) return null;
  const last = list[at]?.criteria ?? [];
  const latest = at === list.length - 1;
  const which = latest ? "latest attempt" : `attempt ${at + 1} of ${list.length}`;
  const graded = last.filter((c) => c.grade !== "not_graded");
  const hits = last.filter((c) => c.grade === "hit").length;
  return (
    <details className="mt-0.5">
      <summary className="cursor-pointer text-[11px] text-secondary">
        {`${graded.length ? `Items: ${hits} of ${graded.length} hit` : "Items: not graded"}${latest ? "" : ` (on ${which}; later attempts kept no item grades)`}`}
      </summary>
      <ul aria-label={`Item grades on the ${which}`} className="mt-1 space-y-0.5">
        {last.map((c) => (
          <li key={c.id} className="text-[11px]">
            <span className="text-primary">{c.label}</span> <span className={`font-semibold ${GRADE[c.grade].cls}`}>{GRADE[c.grade].text}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}
