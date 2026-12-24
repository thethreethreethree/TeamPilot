"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { SUPERSEDED } from "@/lib/hooks/useLatestOnly";

/**
 * A panel whose read failed: its own sentence, announced, with Try again. Before, these lines were a dead end — the
 * only way back was reloading the whole page, losing whatever else was open on it (2026-12-24 sweep: about sixty
 * "Couldn't load …" lines offered no retry).
 *
 * When onRetry returns a promise the button says Trying… until it settles; if this line is still on screen after
 * that, the read failed again and the line says so, so a second failure is announced instead of looking like nothing
 * happened (cross-exam 2026-12-24). A retry that hides this line (it clears the failure first) needs neither. A retry
 * that a newer load replaced resolves to SUPERSEDED: its answer says nothing, so the line goes back to Try again.
 *
 * It holds a button, so it never goes inside a <label>: a button there would join the field's accessible name.
 */
export default function LoadFailedLine({
  children,
  onRetry,
  className = "text-xs text-muted",
}: {
  children: ReactNode;
  onRetry: () => void | Promise<unknown>;
  className?: string;
}) {
  const [phase, setPhase] = useState<"idle" | "trying" | "failedAgain">("idle");
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const click = () => {
    const out = onRetry();
    if (out && typeof (out as Promise<unknown>).then === "function") {
      setPhase("trying");
      (out as Promise<unknown>).then(
        (v) => mounted.current && setPhase(v === SUPERSEDED ? "idle" : "failedAgain"),
        () => mounted.current && setPhase("failedAgain"),
      );
    }
  };
  return (
    <span role="alert" className={`flex flex-wrap items-center gap-2 ${className}`}>
      <span>
        {children}
        {phase === "failedAgain" && " It still did not load."}
      </span>
      <button
        type="button"
        onClick={click}
        disabled={phase === "trying"}
        className="rounded-lg border border-default px-2 py-0.5 text-primary hover:bg-surface-raised disabled:opacity-60"
      >
        {phase === "trying" ? "Trying…" : "Try again"}
      </button>
    </span>
  );
}
