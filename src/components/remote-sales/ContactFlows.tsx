"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

/**
 * A contact's flows and what's next with them (gap C-ENG-44; Gong's contact panel "In flow · To-dos"). Every flow this
 * person is in, on any deal the viewer can see, at its current step — the step is the to-do, with its due date. Read
 * from the enrolments route (?contactId=), the same replay Engage's Today uses, so the two never disagree.
 */
type Item = {
  enrolmentId: string; flowName: string; prospectId: string; dealName: string | null;
  state: "active" | "paused" | "finished" | "removed"; stepIndex: number; stepCount: number;
  step: { kind: string; title: string } | null; dueAt: string | null; overdue: boolean; snoozedUntil: string | null;
};
const STATE: Record<Item["state"], string> = { active: "Active", paused: "Paused", finished: "Finished", removed: "Removed" };
const KIND: Record<string, string> = { email: "Email", call: "Call", task: "Task", linkedin: "LinkedIn" };
const when = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });

export function ContactFlows({ contactId }: { contactId: string }) {
  const [items, setItems] = useState<Item[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    fetch(`/api/coach/remote/engage/enrolments?contactId=${contactId}`, { cache: "no-store" })
      .then(async (r) => {
        if (!r.ok) throw new Error(String(r.status));
        const w = (await r.json()) as { items?: Item[] };
        if (!Array.isArray(w.items)) throw new Error("bad shape");
        return w.items;
      })
      .then((x) => { if (live) setItems(x); })
      .catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [contactId]);

  // Active and paused first (what's still to do), then finished and removed.
  const order = (i: Item) => (i.state === "active" ? 0 : i.state === "paused" ? 1 : 2);
  const sorted = items ? [...items].sort((a, b) => order(a) - order(b) || (a.dueAt ?? "").localeCompare(b.dueAt ?? "")) : null;

  return (
    <section aria-label="In flows" className="rounded-xl border border-default bg-surface p-4">
      <h3 className="mb-2 text-sm font-semibold text-primary">In flows</h3>
      {!items && !failed && <p className="text-xs text-muted">Loading…</p>}
      {failed && <p role="alert" className="text-xs text-amber-700 dark:text-amber-400">Their flows couldn&apos;t be loaded.</p>}
      {sorted && sorted.length === 0 && <p className="text-xs text-muted">Not in any flow. Add them from a deal&apos;s Engage section.</p>}
      {sorted && sorted.length > 0 && (
        <ul className="space-y-2 text-xs">
          {sorted.map((i) => (
            <li key={i.enrolmentId}>
              <p className="font-medium text-primary">{i.flowName}</p>
              <p className="text-[11px] text-muted">
                {[i.dealName ?? "Unnamed deal", STATE[i.state], i.state === "active" || i.state === "paused" ? `step ${Math.min(i.stepIndex + 1, i.stepCount)} of ${i.stepCount}` : null].filter(Boolean).join(" · ")}
              </p>
              {i.step && (i.state === "active" || i.state === "paused") && (
                <p className={i.overdue ? "text-amber-700 dark:text-amber-400" : "text-secondary"}>
                  To do: {KIND[i.step.kind] ?? "Step"} — {i.step.title}
                  {i.dueAt && ` · ${i.overdue ? "overdue since" : i.snoozedUntil ? "snoozed to" : "due"} ${when(i.dueAt)}`}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
      {sorted && sorted.some((i) => i.state === "active") && (
        <Link href="/dashboard/remote-sales/engage" className="mt-2 inline-block text-xs text-brand hover:underline">Open Engage</Link>
      )}
    </section>
  );
}
