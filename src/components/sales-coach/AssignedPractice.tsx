"use client";

import { useEffect, useState } from "react";
import LoadFailedLine from "@/components/ui/LoadFailedLine";
import Link from "next/link";
import { Award, ClipboardList } from "lucide-react";
import { LEVEL_WORD, certificationsOf } from "@/lib/coach/remote/certifications";
import { AttemptItems } from "@/components/sales-coach/PracticeCriteriaCard";

/**
 * "Assigned to you" — the practice scenarios a manager gave this rep, with due date and status in words (RSS Phase 7,
 * Gong F17.10). Each opens the role-play seeded with the scenario (?assignment=), and the attempt is recorded for the
 * rep and the manager. Renders nothing when there is nothing assigned (or before migration 0282).
 */
type Item = {
  id: string;
  dueAt: string;
  state: "due" | "overdue" | "attempted" | "passed" | "not_passed_yet";
  best: number | null;
  assignedByName: string | null;
  selfStarted?: boolean;
  scenario: { title: string; channel: string; difficulty: string; pass_score: number | null } | null;
  attempts?: Array<{ score: number; passed: boolean | null; createdAt: string; criteria?: Array<{ id: string; label: string; grade: "hit" | "partial" | "missed" | "not_graded" }> }>;
};
const STATE: Record<Item["state"], string> = {
  due: "Due",
  overdue: "Overdue",
  attempted: "Done",
  passed: "Passed",
  not_passed_yet: "Not passed yet",
};
const when = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });

export function AssignedPractice() {
  const [items, setItems] = useState<Item[] | null>(null);
  // A failed read is said (2026-11-23). With nothing assigned the panel stays hidden; a failed read used to hide it the
  // same way, so a rep with OVERDUE practice saw nothing at all.
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    fetch("/api/coach/remote/assignments")
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((j: { available?: boolean; assignments?: Item[] }) => {
        if (live) setItems(j?.available ? (j.assignments ?? []) : []);
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [attempt]);
  if (failed) {
    return (
      <LoadFailedLine
        onRetry={() => {
          setFailed(false);
          setAttempt((n) => n + 1);
        }}
        className="rounded-2xl border border-default bg-surface p-4 text-xs text-muted"
      >
        Couldn&apos;t load the practice assigned to you.
      </LoadFailedLine>
    );
  }
  if (!items || items.length === 0) return null;
  const open = items.filter((i) => i.state === "due" || i.state === "overdue" || i.state === "not_passed_yet");
  const done = items.filter((i) => !open.includes(i));
  return (
    <section className="rounded-2xl border border-default bg-surface p-4 space-y-2" aria-label="Assigned to you">
      <p className="flex items-center gap-1.5 text-sm font-semibold text-primary">
        <ClipboardList className="h-4 w-4 text-brand" aria-hidden /> Assigned to you
      </p>
      <ul className="space-y-1.5">
        {[...open, ...done].map((i) => (
          <li key={i.id} className="flex flex-wrap items-center gap-2 text-xs">
            <Link href={`/dashboard/remote-sales/practice?assignment=${i.id}`} className="font-semibold text-brand hover:underline">
              {i.scenario?.title ?? "Practice"}
            </Link>
            <span className="text-muted">
              {i.scenario ? `${i.scenario.channel === "in_person" ? "In person" : i.scenario.channel === "phone" ? "Phone" : "Video"} · ${i.scenario.difficulty}` : ""}
              {i.selfStarted ? " · you started this" : i.assignedByName ? ` · from ${i.assignedByName}` : ""}
            </span>
            <span className={`ml-auto ${i.state === "overdue" ? "font-semibold text-primary" : "text-secondary"}`}>
              {STATE[i.state]}
              {i.state === "due" || i.state === "overdue" ? ` ${when(i.dueAt)}` : ""}
              {i.best !== null ? ` · best ${i.best}/100` : ""}
              {i.scenario?.pass_score != null ? ` (pass ${i.scenario.pass_score})` : ""}
            </span>
            {/* 0549 + A10: the item grades the manager sees on this rep's latest graded attempt, the rep sees too. */}
            <div className="basis-full"><AttemptItems attempts={i.attempts} /></div>
          </li>
        ))}
      </ul>
      {/* C-ENAB-25: the scenarios this rep is certified on — the first attempt that passed each, kept on the record. */}
      {certificationsOf(items).length > 0 && (
        <div aria-label="Certified" className="border-t border-default pt-2">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-primary"><Award className="h-3.5 w-3.5 text-brand" aria-hidden /> Certified</p>
          <ul className="mt-1 space-y-1">
            {certificationsOf(items).map((c) => (
              <li key={c.assignmentId} className="flex flex-wrap items-baseline gap-2 text-xs">
                <span className="text-primary">{c.title}</span>
                <span className="text-muted">{c.difficulty ? `${LEVEL_WORD[c.difficulty] ?? c.difficulty} · ` : ""}{c.score}/100 (pass {c.passScore}) · {when(c.certifiedAt)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
