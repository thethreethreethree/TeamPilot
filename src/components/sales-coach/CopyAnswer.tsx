"use client";

import { useState } from "react";
import { Copy } from "lucide-react";

/**
 * Copy an Ask answer out (C-AI-61, Gong's Copy on Assistant answers). The caller passes the answer as plain text —
 * citations already turned into call times or names (citedPlainText / namedPlainText) — so a pasted answer still says
 * what it rests on. Nothing is saved; a failed copy is said, not swallowed.
 */
export function CopyAnswer({ text, label = "Copy answer" }: { text: string; label?: string }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  const copy = () => {
    const done = navigator.clipboard?.writeText(text);
    if (!done) return setState("failed");
    void done.then(() => setState("copied"), () => setState("failed"));
  };
  return (
    <span className="inline-flex items-center gap-1.5">
      <button type="button" onClick={copy} aria-label={label} className="inline-flex items-center gap-1 text-[11px] text-secondary hover:text-primary">
        <Copy className="h-3 w-3" aria-hidden /> {state === "copied" ? "Copied" : "Copy"}
      </button>
      {state === "failed" && <span role="alert" className="text-[11px] text-amber-700 dark:text-amber-300">Couldn&apos;t copy — select the text instead.</span>}
    </span>
  );
}

/** An answer whose [A1] / [P1] markers name accounts or deals, as plain text with each resolved marker as its name. Pure. */
export function namedPlainText(text: string, prefix: "A" | "P", citations: { ref: number; name: string }[]): string {
  const byRef = new Map(citations.map((c) => [c.ref, c.name]));
  return text.replace(new RegExp(`\\[${prefix}(\\d+)\\]`, "g"), (m, n: string) => {
    const name = byRef.get(Number(n));
    return name ? `(${name})` : m;
  });
}
