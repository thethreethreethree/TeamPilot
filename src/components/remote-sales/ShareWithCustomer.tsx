"use client";

import { useCallback, useEffect, useState } from "react";
import { Copy, Link2 } from "lucide-react";
import { sendJson } from "@/lib/http/fetchJson";
import { useBusyLatch } from "@/lib/hooks/useSubmitLatch";
import LoadFailedLine from "@/components/ui/LoadFailedLine";

/**
 * Share a call with a customer (RSS Phase 10, 0399; Gong F9.11, F9.12): a link to the whole call or a clip, an expiry,
 * revoke, and how often each link was opened. Switched off platform-wide until the recording-notice wording (D11) is
 * settled — then this says so and nothing can be made. A clip shares the transcript only. Shown to the call's rep and
 * company admins (the route answers 404 to anyone else, and this hides).
 * Embeds (0405, F9.14): a player-only link to put the recording in another site's page, and the internal embed code
 * (plays for someone signed in who may see the call) — under the same switch.
 */
type Link = { id: string; kind?: "link" | "player"; clip: { startMs: number; endMs: number } | null; expiresAt: string; revokedAt: string | null; createdAt: string; views: number; lastViewedAt: string | null };
const mmss = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.floor((ms % 60000) / 1000)).padStart(2, "0")}`;
const toMs = (s: string) => {
  const m = /^(\d{1,3}):([0-5]\d)$/.exec(s.trim());
  return m ? (Number(m[1]) * 60 + Number(m[2])) * 1000 : null;
};

export function ShareWithCustomer({ sessionId }: { sessionId: string }) {
  const [state, setState] = useState<{ enabled: boolean; offMessage: string | null; origin?: string; links: Link[] } | "hidden" | "failed" | null>(null);
  const [days, setDays] = useState(14);
  // Revoking asks first (audit 2026-12-15): it stops the customer's link at once and can't be undone; API keys already ask.
  const [confirmRevoke, setConfirmRevoke] = useState<string | null>(null);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [made, setMade] = useState<string | null>(null);
  const [kind, setKind] = useState<"link" | "player">("link");
  const [embedCode, setEmbedCode] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  // A re-read that failed over links already on screen (cross-exam round 27): after a write with no answer the connection
  // is often still down, and replacing the panel with "Couldn't load" hid the "may have gone through" line, so the person
  // was invited to make the link again. Only a failed FIRST read replaces the panel; a failed re-read keeps it, with a notice.
  const [refreshFailed, setRefreshFailed] = useState(false);
  const load = useCallback(async () => {
    const failed = () => {
      setState((prev) => (prev !== null && typeof prev === "object" ? prev : "failed"));
      setRefreshFailed(true);
    };
    try {
      const r = await fetch(`/api/coach/remote/${sessionId}/share-links`, { cache: "no-store" });
      if (r.status === 404) return setState("hidden");
      if (!r.ok) return failed();
      setState((await r.json()) as { enabled: boolean; offMessage: string | null; origin?: string; links: Link[] });
      setRefreshFailed(false);
    } catch {
      failed();
    }
  }, [sessionId]);
  useEffect(() => {
    void load();
  }, [load]);
  // One write at a time (audit 2026-12-15): a double click on Make a link made two links.
  const { busy, run } = useBusyLatch();
  const post = (body: Record<string, unknown>) => run(() => postNow(body));
  const postNow = async (body: Record<string, unknown>) => {
    setMsg(null);
    const r = await sendJson(`/api/coach/remote/${sessionId}/share-links`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const j = r.j as { error?: string; url?: string; embedCode?: string };
    if (!r.ok) { if (r.unknown) await load(); return setMsg(j.error ?? "Couldn't do that."); }
    // Only a new link replaces what's shown (review 2026-11-30: a revoke cleared the embed code, shown once).
    if (j.url) {
      setMade(j.url);
      setEmbedCode(j.embedCode ?? null);
    }
    void load();
  };
  if (state === null || state === "hidden") return null;
  if (state === "failed") return <LoadFailedLine onRetry={() => void load()} className="text-xs text-secondary">Couldn&apos;t load this call&apos;s share links.</LoadFailedLine>;
  const clip = kind === "player" ? null : from.trim() || to.trim() ? { startMs: toMs(from), endMs: toMs(to) } : null;
  const internalEmbed = `<iframe src="${state.origin ?? ""}/embed/call/${sessionId}" width="100%" height="420" style="border:0" title="Call"></iframe>`;
  const clipBad = clip !== null && (clip.startMs === null || clip.endMs === null || clip.endMs <= clip.startMs);
  return (
    <section aria-label="Share with the customer" className="rounded-xl border border-default bg-surface p-3 text-xs">
      <h3 className="flex items-center gap-1.5 text-sm font-semibold text-primary"><Link2 className="h-4 w-4 text-brand" aria-hidden /> Share with the customer</h3>
      {!state.enabled ? (
        <p className="mt-1 text-secondary">{state.offMessage}</p>
      ) : (
        <>
          <p className="mt-1 text-secondary">A link anyone with it can open, signed out, until it expires or you revoke it. A clip shares its transcript only; a whole call includes the recording unless part of it was trimmed.</p>
          <div className="mt-2 flex flex-wrap items-center gap-3 text-secondary" role="radiogroup" aria-label="What to make">
            <label className="flex items-center gap-1"><input type="radio" name={`kind-${sessionId}`} checked={kind === "link"} onChange={() => setKind("link")} /> A link (transcript, and the recording)</label>
            <label className="flex items-center gap-1"><input type="radio" name={`kind-${sessionId}`} checked={kind === "player"} onChange={() => setKind("player")} /> A player for another site (the recording only)</label>
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-secondary">
            {kind === "link" && <>Clip (optional) <input value={from} onChange={(e) => setFrom(e.currentTarget.value)} placeholder="m:ss" aria-label="Clip from" className="w-16 rounded border border-default bg-base px-1.5 py-0.5 text-primary" />
            to <input value={to} onChange={(e) => setTo(e.currentTarget.value)} placeholder="m:ss" aria-label="Clip to" className="w-16 rounded border border-default bg-base px-1.5 py-0.5 text-primary" />
            ·</>} expires in <input type="number" min={1} max={90} value={days} onChange={(e) => setDays(Math.min(90, Math.max(1, Math.round(Number(e.currentTarget.value) || 1))))} aria-label="Expires in days" className="w-14 rounded border border-default bg-base px-1.5 py-0.5 text-primary" /> days
            <button type="button" disabled={clipBad || busy} onClick={() => void post({ days, kind, ...(clip ? { startMs: clip.startMs, endMs: clip.endMs } : {}) })} className="rounded-lg bg-brand px-3 py-1 font-semibold text-black disabled:opacity-50">{kind === "player" ? "Make a player" : "Make a link"}</button>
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
      {made && embedCode && (
        <p className="mt-1 flex flex-wrap items-center gap-2">
          <code className="break-all text-primary">{embedCode}</code>
          <button type="button" onClick={() => void navigator.clipboard.writeText(embedCode).catch(() => setMsg("Couldn't copy — select the code instead."))} className="inline-flex items-center gap-1 rounded border border-default px-1.5 py-0.5"><Copy className="h-3 w-3" aria-hidden /> Copy embed code</button>
        </p>
      )}
      {state.enabled && (
        <details className="mt-2">
          <summary className="cursor-pointer text-secondary">Embed in your team&apos;s wiki</summary>
          <p className="mt-1 text-secondary">Plays for people signed in to EloState who may see this call. A wiki on another site usually can&apos;t pass on their sign-in, so there it shows &quot;Open this call in EloState&quot; instead.</p>
          <p className="mt-1 flex flex-wrap items-center gap-2">
            <code className="break-all text-primary">{internalEmbed}</code>
            <button type="button" onClick={() => void navigator.clipboard.writeText(internalEmbed).catch(() => setMsg("Couldn't copy — select the code instead."))} className="inline-flex items-center gap-1 rounded border border-default px-1.5 py-0.5"><Copy className="h-3 w-3" aria-hidden /> Copy</button>
          </p>
        </details>
      )}
      {msg && <p role="status" className="mt-1 text-amber-700 dark:text-amber-300">{msg}</p>}
      {refreshFailed && <LoadFailedLine onRetry={() => load()} className="mt-1 text-amber-700 dark:text-amber-300">The last refresh of the links did not finish. What is shown is from the last load and may be out of date.</LoadFailedLine>}
      {state.links.length > 0 && (
        <ul className="mt-2 space-y-1">
          {state.links.map((l) => {
            const expired = Date.parse(l.expiresAt) <= Date.now();
            return (
              <li key={l.id} className="flex flex-wrap items-center gap-2 rounded-lg border border-default p-2">
                <span className="text-primary">{l.kind === "player" ? "Player" : l.clip ? `Clip ${mmss(l.clip.startMs)}–${mmss(l.clip.endMs)}` : "Whole call"}</span>
                <span className="text-muted">{l.revokedAt ? "revoked" : expired ? "expired" : `until ${new Date(l.expiresAt).toLocaleDateString()}`}</span>
                <span className="text-secondary">{/* rss-p10b review: a player counts each load of the page it sits in, not each play. */}{l.kind === "player" ? "loaded" : "opened"} {l.views} time{l.views === 1 ? "" : "s"}{l.kind === "player" ? " (page loads, not plays)" : ""}{l.lastViewedAt ? `, last ${new Date(l.lastViewedAt).toLocaleString()}` : ""}</span>
                {!l.revokedAt && !expired && (confirmRevoke === l.id ? (
                  <span className="ml-auto inline-flex items-center gap-2">
                    <span className="text-secondary">The customer loses access now.</span>
                    <button type="button" disabled={busy} onClick={() => { setConfirmRevoke(null); void post({ revoke: l.id }); }} className="font-semibold text-primary hover:underline disabled:opacity-50">Revoke</button>
                    <button type="button" onClick={() => setConfirmRevoke(null)} className="text-muted hover:text-primary">Keep it</button>
                  </span>
                ) : (
                  <button type="button" disabled={busy} onClick={() => setConfirmRevoke(l.id)} className="ml-auto text-muted hover:text-primary disabled:opacity-50">Revoke…</button>
                ))}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
