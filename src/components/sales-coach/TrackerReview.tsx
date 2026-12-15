"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { accuracyWords } from "@/lib/coach/remote/trackerReview";
import { errorText } from "@/lib/http/errorText";

/**
 * Review a tracker's hits (0483; Gong gap C-CI-53). A manager marks each recent catch right or wrong; the tracker's
 * accuracy is the share of reviewed hits marked right, shown from 5 reviews. Marking again changes the verdict (the
 * newest mark counts). Each hit opens its call at the moment it was said.
 */
type Hit = { id: number; sessionId: string; atMs: number | null; speaker: string; matched: string; at: string; verdict: "right" | "wrong" | null };
type Res = { accuracy: { reviewed: number; right: number; wrong: number; rate: number | null }; hits: Hit[] };
export function TrackerReview({ trackerId }: { trackerId: string }) {
  const [res, setRes] = useState<Res | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState<number | null>(null);
  const load = useCallback(async () => {
    try {
      const r = await fetch(`/api/coach/remote/trackers/${trackerId}/review`, { cache: "no-store" });
      const j = (await r.json().catch(() => ({}))) as Partial<Res> & { error?: string };
      if (!r.ok || !j.accuracy || !Array.isArray(j.hits)) throw new Error(j.error ?? "Couldn't load this tracker's hits.");
      setRes({ accuracy: j.accuracy, hits: j.hits });
      setErr(null);
    } catch (e) {
      setErr(errorText(e, "Couldn't load this tracker's hits."));
    }
  }, [trackerId]);
  useEffect(() => {
    void load();
  }, [load]);

  const mark = async (h: Hit, verdict: "right" | "wrong") => {
    setBusy(h.id);
    try {
      const r = await fetch(`/api/coach/remote/trackers/${trackerId}/review`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ hitId: h.id, verdict }) });
      const j = (await r.json().catch(() => ({}))) as { error?: string };
      if (!r.ok) throw new Error(j.error ?? "Couldn't save that review.");
      await load();
    } catch (e) {
      setErr(errorText(e, "Couldn't save that review."));
    } finally {
      setBusy(null);
    }
  };

  return (
    <section aria-label="Review hits" className="mt-2 w-full space-y-2 rounded-lg border border-default bg-base/40 p-2 text-xs">
      <p className="font-semibold text-primary">Review hits</p>
      {err && <p role="alert" className="text-amber-700 dark:text-amber-300">{err}</p>}
      {res && (
        <>
          <p className="text-secondary">{accuracyWords(res.accuracy)}</p>
          {res.hits.length === 0 ? (
            <p className="text-muted">No hits on calls you can open yet.</p>
          ) : (
            <ul className="space-y-1">
              {res.hits.map((h) => (
                <li key={h.id} className="flex flex-wrap items-center gap-2">
                  <Link href={`/dashboard/remote-sales/calls/${h.sessionId}${h.atMs !== null ? `?t=${Math.floor(h.atMs / 1000)}` : ""}`} className="min-w-0 flex-1 truncate text-primary hover:underline">
                    &ldquo;{h.matched}&rdquo; <span className="text-muted">· {h.speaker === "rep" ? "rep" : h.speaker === "customer" ? "customer" : "speaker unknown"} · {new Date(h.at).toLocaleDateString(undefined, { month: "short", day: "numeric" })}</span>
                  </Link>
                  {(["right", "wrong"] as const).map((v) => (
                    <button
                      key={v}
                      type="button"
                      disabled={busy === h.id}
                      aria-pressed={h.verdict === v}
                      onClick={() => void mark(h, v)}
                      className={`rounded px-1.5 py-0.5 ${h.verdict === v ? (v === "right" ? "bg-emerald-500/15 font-semibold text-emerald-700 dark:text-emerald-300" : "bg-red-500/15 font-semibold text-red-700 dark:text-red-300") : "border border-default text-secondary hover:text-primary"} disabled:opacity-50`}
                    >
                      {v === "right" ? "Right" : "Wrong"}
                    </button>
                  ))}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
