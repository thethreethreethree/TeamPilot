"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { SUPERSEDED } from "@/lib/hooks/useLatestOnly";

/**
 * A paid run whose answer was lost and may still be running (sweep 2026-12-25, review round 41): its own sentence,
 * announced, with a read-only Check again. The paid button stays held while this line shows.
 *
 * The caller removes the line once a read shows the new copy, or shows nothing new after the route's time is up, and
 * swaps it for LoadFailedLine when a read fails. So a check that leaves this line on screen was a read that worked and
 * showed nothing new yet, and the line says so.
 */
export default function StillRunningLine({
  children,
  onCheck,
  className = "text-xs text-muted",
}: {
  children: ReactNode;
  onCheck: () => void | Promise<unknown>;
  className?: string;
}) {
  const [phase, setPhase] = useState<"idle" | "checking" | "nothingYet">("idle");
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const click = () => {
    const out = onCheck();
    if (out && typeof (out as Promise<unknown>).then === "function") {
      setPhase("checking");
      (out as Promise<unknown>).then(
        (v) => mounted.current && setPhase(v === SUPERSEDED ? "idle" : "nothingYet"),
        () => mounted.current && setPhase("idle"),
      );
    }
  };
  return (
    <span role="status" className={`flex flex-wrap items-center gap-2 ${className}`}>
      <span>
        {children}
        {phase === "nothingYet" && " Nothing new yet."}
      </span>
      <button
        type="button"
        onClick={click}
        disabled={phase === "checking"}
        className="rounded-lg border border-default px-2 py-0.5 text-primary hover:bg-surface-raised disabled:opacity-60"
      >
        {phase === "checking" ? "Checking…" : "Check again"}
      </button>
    </span>
  );
}
