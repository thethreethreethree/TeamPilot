"use client";

import { useCallback, useEffect, useState } from "react";
import { Copy, Link2 } from "lucide-react";

/**
 * Share a call with a customer (RSS Phase 10, 0399; Gong F9.11, F9.12): a link to the whole call or a clip, an expiry,
 * revoke, and how often each link was opened. Switched off platform-wide until the recording-notice wording (D11) is
 * settled — then this says so and nothing can be made. A clip shares the transcript only. Shown to the call's rep and
 * company admins (the route answers 404 to anyone else, and this hides).
 */
type Link = { id: string; clip: { startMs: number; endMs: number } | null; expiresAt: string; revokedAt: string | null; createdAt: string; views: number; lastViewedAt: string | null };
const mmss = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.floor((ms % 60000) / 1000)).padStart(2, "0")}`;
const toMs = (s: string) => {
  const m = /^(\d{1,3}):([0-5]\d)$/.exec(s.trim());
  return m ? (Number(m[1]) * 60 + Number(m[2])) * 1000 : null;
};

export function ShareWithCustomer({ sessionId }: { sessionId: string }) {
  const [state, setState] = useState<{ enabled: boolean; offMessage: string | null; links: Link[] } | "hidden" | "failed" | null>(null);
  const [days, setDays] = useState(14);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [made, setMade] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      const r = await fetch(`/api/coach/remote/${sessionId}/share-links`, { cache: "no-store" });
      if (r.status === 404) return setState("hidden");
      if (!r.ok) return setState("failed");
      setState((await r.json()) as { enabled: boolean; offMessage: string | null; links: Link[] });
    } catch {
      setState("failed");
    }
  }, [sessionId]);
  useEffect(() => {
    void load();
  }, [load]);
  const post = async (body: Record<string, unknown>) => {
    setMsg(null);
    const r = await fetch(`/api/coach/remote/${sessionId}/share-links`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const j = (await r.json().catch(() => ({}))) as { error?: string; url?: string };
    if (!r.ok) return setMsg(j.error ?? "Couldn't do that.");
    if (j.url) setMade(j.url);
    void load();
  };
  if (state === null || state === "hidden") return null;
  if (state === "failed") return <p className="text-xs text-secondary">Couldn&apos;t load this call&apos;s share links.</p>;
  const clip = from.trim() || to.trim() ? { startMs: toMs(from), endMs: toMs(to) } : null;
  const clipBad = clip !== null && (clip.startMs === null || clip.endMs === null || clip.endMs <= clip.startMs);
  return (
    <section aria-label="Share with the customer" className="rounded-xl border border-default bg-surface p-3 text-xs">
      <h3 className="flex items-center gap-1.5 text-sm font-semibold text-primary"><Link2 className="h-4 w-4 text-brand" aria-hidden /> Share with the customer</h3>
      {!state.enabled ? (
        <p className="mt-1 text-secondary">{state.offMessage}</p>
      ) : (
        <>
          <p className="mt-1 text-secondary">A link anyone with it can open, signed out, until it expires or you revoke it. A clip shares its transcript only; a whole call includes the recording unless part of it was trimmed.</p>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-secondary">
            Clip (optional) <input value={from} onChange={(e) => setFrom(e.currentTarget.value)} placeholder="m:ss" aria-label="Clip from" className="w-16 rounded border border-default bg-base px-1.5 py-0.5 text-primary" />
            to <input value={to} onChange={(e) => setTo(e.currentTarget.value)} placeholder="m:ss" aria-label="Clip to" className="w-16 rounded border border-default bg-base px-1.5 py-0.5 text-primary" />
            · expires in <input type="number" min={1} max={90} value={days} onChange={(e) => setDays(Math.min(90, Math.max(1, Math.round(Number(e.currentTarget.value) || 1))))} aria-label="Expires in days" className="w-14 rounded border border-default bg-base px-1.5 py-0.5 text-primary" /> days
            <button type="button" disabled={clipBad} onClick={() => void post({ days, ...(clip ? { startMs: clip.startMs, endMs: clip.endMs } : {}) })} className="rounded-lg bg-brand px-3 py-1 font-semibold text-black disabled:opacity-50">Make a link</button>
          </div>
          {clipBad && <p className="mt-1 text-amber-700 dark:text-amber-300">Give the clip as m:ss to m:ss, the end after the start.</p>}
        </>
      )}
      {made && (
        <p className="mt-2 flex flex-wrap items-center gap-2" role="status">
          <code className="break-all text-primary">{made}</code>
          <button type="button" onClick={() => void navigator.clipboard.writeText(made).catch(() => setMsg("Couldn't copy — select the link instead."))} className="inline-flex items-center gap-1 rounded border border-default px-1.5 py-0.5"><Copy className="h-3 w-3" aria-hidden /> Copy</button>
          <span className="text-muted">Shown once: only a fingerprint of it is kept.</span>
        </p>
      )}
      {msg && <p className="mt-1 text-amber-700 dark:text-amber-300">{msg}</p>}
      {state.links.length > 0 && (
        <ul className="mt-2 space-y-1">
          {state.links.map((l) => {
            const expired = Date.parse(l.expiresAt) <= Date.now();
            return (
              <li key={l.id} className="flex flex-wrap items-center gap-2 rounded-lg border border-default p-2">
                <span className="text-primary">{l.clip ? `Clip ${mmss(l.clip.startMs)}–${mmss(l.clip.endMs)}` : "Whole call"}</span>
                <span className="text-muted">{l.revokedAt ? "revoked" : expired ? "expired" : `until ${new Date(l.expiresAt).toLocaleDateString()}`}</span>
                <span className="text-secondary">opened {l.views} time{l.views === 1 ? "" : "s"}{l.lastViewedAt ? `, last ${new Date(l.lastViewedAt).toLocaleString()}` : ""}</span>
                {!l.revokedAt && !expired && <button type="button" onClick={() => void post({ revoke: l.id })} className="ml-auto text-muted hover:text-primary">Revoke</button>}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
