"use client";

import { Children, isValidElement, useEffect, useRef, useState, type ReactNode } from "react";
import { SUPERSEDED } from "@/lib/hooks/useLatestOnly";
import { NEW_TAB_TITLE, signInAgainLink } from "@/lib/http/signedOut";

/** The sentence a line was given, from its text, including text inside markup such as <strong> (Anomalies). */
function sentenceOf(children: ReactNode): string {
  return Children.toArray(children)
    .map((c) =>
      typeof c === "string" || typeof c === "number"
        ? String(c)
        : isValidElement<{ children?: ReactNode }>(c)
          ? sentenceOf(c.props.children)
          : "",
    )
    .join("");
}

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
  // Signed out, or owing the authenticator code: the line also offers the way back, in a new tab.
  const next = typeof window === "undefined" ? null : signInAgainLink(sentenceOf(children), window.location.pathname, window.location.search);
  return (
    <span role="alert" className={`flex flex-wrap items-center gap-2 ${className}`}>
      <span>
        {children}
        {phase === "failedAgain" && " It still did not load."}
      </span>
      {next && (
        // A new tab, like SessionWatch's notice: in this tab the sign-in replaced the page and threw away what was typed
        // (supervisor round 15). This line only shows while the page is still here, which is when SessionWatch holds it.
        // Try again stays beside it (supervisor round 17): after signing in there, coming back here and pressing it loads
        // the panel; the link alone left the line a dead end, and for a sign-in that only could not be verified, Try
        // again is the whole fix.
        <a
          href={next.href}
          target="_blank"
          rel="noopener"
          title={NEW_TAB_TITLE}
          className="rounded-lg border border-default px-2 py-0.5 text-primary hover:bg-surface-raised"
        >
          {next.label}
        </a>
      )}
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
