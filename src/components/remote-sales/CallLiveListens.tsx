"use client";

import { useCallback, useEffect, useState } from "react";
import { Headphones } from "lucide-react";

type Listen = { at: string; you: boolean; name: string };

// While the call is live its rep checks again this often, so a listener shows up during the call.
const POLL_MS = 30_000;

const when = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
};

/**
 * Who listened to this call while it was live (review round 64). Shown on the call's page to its rep, and to a manager
 * who may see the rep; anyone else sees only their own listening. Nothing shows when nobody listened; a failed check
 * says so, with a Try again that only reads.
 */
export function CallLiveListens({ sessionId, live }: { sessionId: string; live: boolean }) {
  const [listens, setListens] = useState<Listen[] | null>(null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    try {
      const r = await fetch(`/api/coach/remote/${encodeURIComponent(sessionId)}/live-listens`, { cache: "no-store" });
      if (!r.ok) throw new Error(String(r.status));
      const j = (await r.json()) as { listens?: Listen[] };
      setListens(Array.isArray(j.listens) ? j.listens : []);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, [sessionId]);

  useEffect(() => {
    setListens(null);
    setFailed(false);
    void load();
    if (!live) return;
    const t = setInterval(() => void load(), POLL_MS);
    return () => clearInterval(t);
  }, [load, live]);

  if (!failed && (!listens || listens.length === 0)) return null;
  return (
    <section aria-label="Listened to live" className="rounded-2xl border border-default bg-base p-3 space-y-1">
      <div className="flex flex-wrap items-center gap-2">
        <Headphones className="h-4 w-4 text-secondary" aria-hidden />
        <p className="text-sm font-semibold text-primary">Listened to live</p>
      </div>
      {listens && listens.length > 0 && (
        <ul className="text-xs text-secondary space-y-0.5">
          {listens.map((l, i) => (
            <li key={`${l.at}-${i}`}>
              {l.you ? "You" : l.name} started listening{when(l.at) ? ` at ${when(l.at)}` : ""}
            </li>
          ))}
        </ul>
      )}
      {failed && (
        <p role="status" className="flex flex-wrap items-center gap-2 text-xs text-amber-700 dark:text-amber-300">
          {listens && listens.length > 0 ? "Couldn't check again just now for anyone else listening." : "Couldn't check who listened to this call live."}
          <button type="button" onClick={() => void load()} className="rounded-lg border border-default px-2 py-0.5 text-xs text-primary">
            Try again
          </button>
        </p>
      )}
    </section>
  );
}
