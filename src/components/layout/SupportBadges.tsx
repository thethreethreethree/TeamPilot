"use client";

import { useEffect, useState } from "react";
import { SUPPORT_SEEN_EVENT, unseenAnswers, type SupportAnswer } from "@/lib/support/supportWaiting";

const BADGE = "ml-auto rounded-full bg-amber-500/20 px-1.5 text-[10px] font-semibold tabular-nums text-amber-700 dark:text-amber-300";

/**
 * The count on EloState support's "Support requests" sidebar item (C-COM-14 notifications, 2026-12-26): requests never
 * answered, or answered and then written to again by the sender. Same pattern as SecurityWaitingBadge: nothing at zero
 * or when the count couldn't be read (a failed read never shows as "0 waiting"); re-read when the path changes.
 */
export function SupportWaitingBadge({ refreshKey }: { refreshKey: string }) {
  const [n, setN] = useState<{ waiting: number; atLeast: boolean } | null>(null);
  useEffect(() => {
    let live = true;
    fetch("/api/admin/support/waiting", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((j: { waiting?: unknown; atLeast?: unknown }) => live && setN(typeof j.waiting === "number" ? { waiting: j.waiting, atLeast: j.atLeast === true } : null))
      .catch(() => live && setN(null));
    return () => {
      live = false;
    };
  }, [refreshKey]);
  if (!n || n.waiting <= 0) return null;
  const shown = `${n.waiting}${n.atLeast ? "+" : ""}`;
  return (
    <span className={BADGE} aria-label={`${n.atLeast ? "At least " : ""}${n.waiting} support ${n.waiting === 1 ? "request" : "requests"} waiting for an answer`}>
      {shown}
    </span>
  );
}

/**
 * The count on "My feedback" (C-COM-14 notifications, 2026-12-26): reports EloState support answered since their thread
 * was last opened on this device. Opening the thread (My feedback) marks it seen and updates this count in place.
 * Nothing at zero or when the answers couldn't be read.
 */
export function SupportAnswersBadge({ refreshKey }: { refreshKey: string }) {
  const [answers, setAnswers] = useState<SupportAnswer[] | null>(null);
  const [, setSeenTick] = useState(0);
  useEffect(() => {
    let live = true;
    fetch("/api/feedback/support-answers", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((j: { answers?: unknown }) => live && setAnswers(Array.isArray(j.answers) ? (j.answers as SupportAnswer[]) : null))
      .catch(() => live && setAnswers(null));
    return () => {
      live = false;
    };
  }, [refreshKey]);
  useEffect(() => {
    const bump = () => setSeenTick((t) => t + 1);
    window.addEventListener(SUPPORT_SEEN_EVENT, bump);
    window.addEventListener("storage", bump);
    return () => {
      window.removeEventListener(SUPPORT_SEEN_EVENT, bump);
      window.removeEventListener("storage", bump);
    };
  }, []);
  if (!answers) return null;
  const n = unseenAnswers(answers);
  if (n <= 0) return null;
  return (
    <span className={BADGE} aria-label={`EloState support answered ${n} ${n === 1 ? "report" : "reports"} of yours you haven't opened on this device`}
      title="Answers you haven't opened on this device">
      {n}
    </span>
  );
}
