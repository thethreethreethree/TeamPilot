"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Sparkles } from "lucide-react";

/**
 * Ask from the home screens (gap C-AI-41; Gong "Ask Anything" on the home page). A box on Today and the Calls home that
 * opens the Assistant with the question already asked across your pipeline — the one place cross-deal questions are
 * answered (askPipeline), so this adds an entry, not a second assistant. Nothing is asked until the person submits.
 */
export const ASSISTANT_PATH = "/dashboard/remote-sales/assistant";

export function HomeAsk() {
  const router = useRouter();
  const [q, setQ] = useState("");
  const ok = q.trim().length >= 3;
  return (
    <form
      aria-label="Ask about your pipeline"
      className="flex flex-wrap items-center gap-2 rounded-xl border border-default bg-surface p-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (ok) router.push(`${ASSISTANT_PATH}?q=${encodeURIComponent(q.trim().slice(0, 500))}`);
      }}
    >
      <Sparkles className="h-4 w-4 shrink-0 text-brand" aria-hidden />
      <input
        value={q}
        onChange={(e) => setQ(e.currentTarget.value)}
        maxLength={500}
        aria-label="Ask anything about your deals"
        placeholder="Ask anything about your deals — “which deals have no next call booked?”"
        className="min-w-0 flex-1 rounded-lg border border-default bg-base px-2 py-1.5 text-xs text-primary"
      />
      <button type="submit" disabled={!ok} className="rounded-lg bg-brand px-3 py-1.5 text-xs font-semibold text-black disabled:opacity-50">Ask</button>
    </form>
  );
}
