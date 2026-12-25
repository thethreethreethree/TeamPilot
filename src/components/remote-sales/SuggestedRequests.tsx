"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { REQUEST_CATEGORY_LABEL, type RequestCategory } from "@/lib/coach/remote/requestPhrases";
import { TITLE_MAX } from "@/lib/coach/remote/featureRequests";
import { errorText } from "@/lib/http/errorText";
import { sendJson } from "@/lib/http/fetchJson";

/**
 * Possible feature requests (Gong gap C-CS-06), inside Feature requests from calls on Market: customer lines that read
 * like an ask and nobody has flagged. Each shows the customer's words, plays from its moment, and can be filed in the
 * person's own words through the same route the call page uses. Nothing is filed for them (§3.3), and no AI reads the
 * calls: the lines are matched by fixed phrasings (requestPhrases.ts), said under the list.
 */
type Suggestion = { sessionId: string; seq: number; t: number | null; text: string; category: RequestCategory; label: string | null; startedAt: string };
type Data = { available: boolean; calls?: number; suggestions?: Suggestion[]; more?: boolean };

const keyOf = (s: Suggestion) => `${s.sessionId}|${s.seq}`;
const clock = (t: number) => `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`;

export function SuggestedRequests({ days, onFiled }: { days: 90 | 365; onFiled: () => void }) {
  const [d, setD] = useState<Data | null>(null);
  const [failed, setFailed] = useState(false);
  // Bumped by Try again: the read runs again for the same period.
  const [attempt, setAttempt] = useState(0);
  const [filing, setFiling] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [filed, setFiled] = useState<Set<string>>(new Set());

  useEffect(() => {
    let live = true;
    setD(null);
    setFailed(false);
    fetch(`/api/coach/remote/feature-requests/suggested?days=${days}`, { cache: "no-store" })
      .then(async (r) => {
        if (!r.ok) throw new Error(String(r.status));
        const j = (await r.json()) as Data;
        if (typeof j?.available !== "boolean" || (j.available && !Array.isArray(j.suggestions))) throw new Error("shape");
        if (live) setD(j);
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [days, attempt]);

  const file = async (s: Suggestion) => {
    const words = title.trim();
    if (!words) return setMsg("Write what they asked for.");
    if (busyRef.current) return; // a double click must not file the same request twice (append-only)
    busyRef.current = true;
    setBusy(true);
    setMsg(null);
    try {
      const r = await sendJson(`/api/coach/remote/${s.sessionId}/feature-requests`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ seq: s.seq, atMs: s.t === null ? null : s.t * 1000, title: words }),
      });
      const j = r.j as { error?: string };
      // No answer: the request may have been filed. The list is read again, and the line says to check it before filing
      // it twice (its words come from sendJson; 2026-12-24 sweep).
      if (!r.ok) { if (r.unknown) onFiled(); throw new Error(j.error ?? "Couldn't save the feature request."); }
      setFiled((f) => new Set(f).add(keyOf(s)));
      setFiling(null);
      setTitle("");
      onFiled();
    } catch (e) {
      setMsg(errorText(e, "Couldn't save the feature request."));
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  if (failed)
    return (
      <div role="alert" className="flex flex-wrap items-center gap-2 text-secondary">
        <span>Couldn&apos;t look for possible requests.</span>
        <button type="button" onClick={() => setAttempt((n) => n + 1)} className="rounded-lg border border-default px-2 py-0.5 text-primary hover:bg-surface-raised">
          Try again
        </button>
      </div>
    );
  if (!d) return <p className="text-muted">Looking through recent calls…</p>;
  if (!d.available) return null;
  const list = (d.suggestions ?? []).filter((s) => !filed.has(keyOf(s)));
  return (
    <div className="space-y-1.5">
      {list.length === 0 ? (
        <p className="text-secondary">No unflagged asks in the last {d.calls ?? 0} calls.</p>
      ) : (
        <ul aria-label="Possible feature requests" className="space-y-1">
          {list.map((s) => {
            const k = keyOf(s);
            return (
              <li key={k} className="rounded-lg border border-default p-2">
                <p className="text-primary">&ldquo;{s.text}&rdquo;</p>
                <p className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-muted">
                  <span>{REQUEST_CATEGORY_LABEL[s.category]}</span>
                  <Link href={`/dashboard/remote-sales/calls/${s.sessionId}${s.t !== null ? `?t=${s.t}` : ""}`} className="text-brand hover:underline">
                    {s.label ?? "A call"} · {new Date(s.startedAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })}{s.t !== null ? ` at ${clock(s.t)}` : ""}
                  </Link>
                  {filing !== k && (
                    <button type="button" onClick={() => { setFiling(k); setTitle(""); setMsg(null); }} className="rounded border border-default px-1.5 py-0.5 text-secondary hover:text-primary">
                      File as a request
                    </button>
                  )}
                </p>
                {filing === k && (
                  <div className="mt-1 flex flex-wrap items-center gap-2">
                    <input
                      autoFocus
                      value={title}
                      maxLength={TITLE_MAX}
                      onChange={(e) => setTitle(e.currentTarget.value)}
                      aria-label="What they asked for"
                      placeholder="What they asked for, e.g. Outlook calendar sync"
                      className="min-w-0 flex-1 rounded border border-default bg-base px-2 py-1 text-primary"
                    />
                    <button type="button" disabled={busy} onClick={() => void file(s)} className="rounded-lg bg-brand/15 px-2 py-1 font-semibold text-primary disabled:opacity-60">
                      {busy ? "Filing…" : "File"}
                    </button>
                    <button type="button" onClick={() => setFiling(null)} className="text-secondary hover:text-primary">Cancel</button>
                    {msg && <p role="alert" className="w-full text-[11px] text-amber-700 dark:text-amber-300">{msg}</p>}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <p className="text-[11px] text-muted">
        Customer lines from the last {d.calls ?? 0} calls you can open that use a phrasing of asking for something: a wish (&ldquo;I wish it…&rdquo;), whether it can (&ldquo;does it integrate with…&rdquo;), plans (&ldquo;any plans to…&rdquo;) or a need (&ldquo;we need it to…&rdquo;). Found by those phrasings, not by AI, so some will not be requests. {d.more ? "The newest 40 shown." : ""}
      </p>
    </div>
  );
}
