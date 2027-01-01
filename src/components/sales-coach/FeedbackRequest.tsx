"use client";

import { useEffect, useRef, useState } from "react";
import LoadFailedLine from "@/components/ui/LoadFailedLine";
import { MessageSquarePlus } from "lucide-react";
import { sendJson } from "@/lib/http/fetchJson";
import { UnsavedResult } from "@/components/system/UnsavedResult";
import { noteLeftAfterSend } from "@/lib/coach/remote/engage/draftKeep";

/**
 * "Request feedback" on a finished phone/video call (RSS Phase 4, Gong F16.1; docs/rss/docs/06-UI-SPEC.md).
 *
 * The rep's side of the coaching loop. Shown only to the call's own rep (the route says `mine`); a manager sees
 * requests in the Coach Assessment inbox instead. States, in words (never colour alone):
 *   · no request yet  → button, with an optional note for the manager;
 *   · open            → "Feedback requested — waiting on <who was asked>" (the rep picks anyone above them when
 *                       there is more than one; the direct manager is the default);
 *   · answered        → "Your manager answered" + ask-again button (a new request, the old one stays on record);
 *                       showing it records that the rep saw the answer (feedback-seen, 0321).
 * Before migration 0278 the route says so and this renders nothing — the call page is unchanged.
 */
type Req = { id: string; createdAt: string; message: string | null; toNamedManager: boolean; recipientId?: string | null; open: boolean };
type Person = { id: string; name: string };
/** `askable`: the rep's managers, nearest first (F16.1 "anyone above you", 2026-12-06); absent from older servers. */
type Wire = { available: false } | { available: true; mine: boolean; requests: Req[]; askable?: Person[] };

const when = (iso: string) => new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

const KEPT_AFTER_SEND = "What you typed after pressing Send is kept here and was not sent.";

export function FeedbackRequest({ sessionId }: { sessionId: string }) {
  const [wire, setWire] = useState<Wire | null>(null);
  const [writing, setWriting] = useState(false);
  const [note, setNote] = useState("");
  // What the box holds now, read when a send finishes (supervisor round 62): words typed while it sent are not the note
  // that was sent, so they stay, with the form open, instead of being wiped with it.
  const noteRef = useRef(note);
  noteRef.current = note;
  // Words added after the sent note keep only what was added (cross-exam round 63): the sent part is the request's note,
  // shown above as "Your note", and calling it "typed after pressing Send, not sent" was untrue.
  const closeIfSent = (sent: string) => {
    const left = noteLeftAfterSend(noteRef.current, sent);
    if (!left.trim()) {
      setNote("");
      setWriting(false);
      return true;
    }
    if (left !== noteRef.current) setNote(left);
    return false;
  };
  const [to, setTo] = useState<string>("");
  const [sending, setSending] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [readFailed, setReadFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  // A request whose send got no answer (supervisor round 31). The requests are read again: one not listed before the
  // press with this note is this one; "absent" (the read worked and shows none) offers Send request again anyway;
  // "failed" keeps it off until Try again reads them (sweep 2026-12-25: the only way out was to change the note or the
  // manager, and the rep may want the same note). `still`: a Try again whose read failed again.
  const [unsure, setUnsure] = useState<{ key: string; note: string; before: Set<string>; read: "absent" | "failed"; still: boolean } | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  // The kept words' sentence holds only while words are kept (cross-exam round 63): after Clear it nothing is.
  const shownInfo = info && !note.trim() ? info.replace(` ${KEPT_AFTER_SEND}`, "") : info;
  const [rechecking, setRechecking] = useState(false);

  useEffect(() => {
    let live = true;
    fetch(`/api/coach/remote/${encodeURIComponent(sessionId)}/feedback-request`)
      .then(async (r) => {
        // A failed read (5xx / network) is said (review 2026-12-21): the vanished panel took "Ask for feedback" with it.
        if (r.status >= 500) throw new Error(String(r.status));
        return r.ok ? ((await r.json()) as Wire) : null;
      })
      .then((w) => {
        if (live && w) setWire(w);
      })
      .catch(() => live && setReadFailed(true));
    return () => {
      live = false;
    };
  }, [sessionId, attempt]);

  // The rep is looking at an answer → record it (0321), so "Your coaching this week" stops listing it. Once per view of
  // the page; best-effort — a failure only leaves the answer listed.
  const answeredShown = !!(wire && wire.available && wire.mine && wire.requests.length > 0 && !wire.requests[wire.requests.length - 1]!.open);
  useEffect(() => {
    if (!answeredShown) return;
    fetch(`/api/coach/remote/${encodeURIComponent(sessionId)}/feedback-seen`, { method: "POST" }).catch(() => {});
  }, [answeredShown, sessionId]);

  if (!wire)
    return readFailed ? (
      <LoadFailedLine
        onRetry={() => {
          setReadFailed(false);
          setAttempt((n) => n + 1);
        }}
      >
        Couldn&apos;t load feedback requests for this call.
      </LoadFailedLine>
    ) : null;
  if (!wire.available || !wire.mine) return null;
  const latest = wire.requests[wire.requests.length - 1] ?? null;
  const askable = wire.askable ?? [];
  const nameOf = (id: string | null | undefined) => (id ? (askable.find((p) => p.id === id)?.name ?? null) : null);
  const waitingOn = latest ? (nameOf(latest.recipientId) ?? (latest.toNamedManager ? "your manager" : "your managers")) : "";

  const sentKey = `${to}|${note.trim()}`;
  const held = unsure?.key === sentKey;
  const shut = held && unsure?.read === "failed";
  const readRequests = () =>
    fetch(`/api/coach/remote/${encodeURIComponent(sessionId)}/feedback-request`)
      .then(async (x) => (x.ok ? ((await x.json()) as Wire) : null))
      .catch(() => null);
  const settle = (h: { key: string; note: string; before: Set<string> }, fresh: Wire) => {
    if (fresh.available && fresh.requests.some((q) => !h.before.has(q.id) && (q.message ?? "").trim() === h.note)) {
      setWire(fresh);
      setUnsure(null);
      const closed = closeIfSent(h.note);
      return setInfo(closed ? "The server did not answer, but the request was sent." : `The server did not answer, but the request was sent. ${KEPT_AFTER_SEND}`);
    }
    setUnsure({ ...h, read: "absent", still: false });
  };
  const recheck = async () => {
    const h = unsure;
    if (!h || rechecking) return;
    setRechecking(true);
    try {
      const fresh = await readRequests();
      if (!fresh) return setUnsure({ ...h, still: true });
      settle(h, fresh);
    } finally {
      setRechecking(false);
    }
  };
  const send = async () => {
    if (shut || sending) return;
    const h = { key: sentKey, note: note.trim(), before: new Set(wire.requests.map((q) => q.id)) };
    setSending(true);
    setErr(null);
    setInfo(null);
    try {
      const r = await sendJson(`/api/coach/remote/${encodeURIComponent(sessionId)}/feedback-request`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: note.trim() || undefined, recipientId: to || undefined }),
      });
      const j = r.j as { request?: Req; error?: string };
      // A 200 whose body was cut off: it was sent, so the form closes and the requests are read again to show it.
      if (r.ok && !j.request) {
        setUnsure(null);
        const closed = closeIfSent(h.note);
        if (!closed) setInfo(`Sent. ${KEPT_AFTER_SEND}`);
        const fresh = await readRequests();
        if (fresh) return setWire(fresh);
        // Keeps the kept-words sentence when words stay in the box (cross-exam round 64: it was overwritten).
        return setInfo(`Sent. The requests could not be read again, so it is not shown yet.${closed ? "" : ` ${KEPT_AFTER_SEND}`}`);
      }
      // No answer: the request may have been sent. The requests are read again to settle it.
      if (r.unknown) {
        const fresh = await readRequests();
        if (!fresh) return setUnsure({ ...h, read: "failed", still: false });
        return settle(h, fresh);
      }
      if (!r.ok) {
        setErr(j.error ?? "Couldn't send the request.");
        return;
      }
      setWire({ ...wire, requests: [...wire.requests, j.request!] });
      setUnsure(null);
      if (!closeIfSent(h.note)) setInfo(`Sent. ${KEPT_AFTER_SEND}`);
    } catch {
      setErr("Couldn't reach the server. Try again.");
    } finally {
      setSending(false);
    }
  };
  const heldLine = !held || !unsure
    ? null
    : unsure.read === "absent"
      ? "The server did not answer, and the requests read again do not show this one, so it probably was not sent. Press Send request again anyway to send it."
      : "The server did not answer, so the request may have been sent, and the requests could not be read again. Send request waits until Try again reads them, so your manager is not asked twice." +
        (unsure.still ? " It still did not load." : "");

  return (
    <section className="rounded-2xl border border-default bg-base p-4 space-y-2" aria-label="Feedback">
      {latest?.open ? (
        <p className="text-xs text-secondary">
          <span className="font-semibold text-primary">Feedback requested</span> {when(latest.createdAt)} — waiting on{" "}
          {waitingOn}.
          {latest.message ? <span className="block text-muted mt-1">Your note: “{latest.message}”</span> : null}
          {note.trim() ? (
            <span className="block mt-1 text-amber-700 dark:text-amber-300">
              {/* Shown and kept nowhere else, so it holds the update reload like a box with words in it. */}
              <UnsavedResult shown={note.trim() !== ""} />
              Typed after pressing Send, kept here and not sent: “{note.trim()}”{" "}
              <button type="button" onClick={() => setNote("")} className="underline">
                Clear it
              </button>
            </span>
          ) : null}
        </p>
      ) : (
        <>
          {latest && (
            <p className="text-xs text-secondary">
              <span className="font-semibold text-primary">Answered.</span> {nameOf(latest.recipientId) ?? "Your manager"} responded to your request from {when(latest.createdAt)} —
              see their comments and corrections on this call.
            </p>
          )}
          {writing ? (
            <div className="space-y-2">
              {askable.length > 1 && (
                <div className="flex flex-wrap items-center gap-2">
                  <label className="text-xs text-muted" htmlFor={`fr-to-${sessionId}`}>
                    Ask
                  </label>
                  <select
                    id={`fr-to-${sessionId}`}
                    value={to || askable[0]!.id}
                    onChange={(e) => setTo(e.target.value === askable[0]!.id ? "" : e.target.value)}
                    className="rounded-lg border border-default bg-surface px-2 py-1 text-xs text-primary"
                  >
                    {askable.map((p, i) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                        {i === 0 ? " (your manager)" : ""}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <label className="block text-xs text-muted" htmlFor={`fr-${sessionId}`}>
                What would you like feedback on? (optional)
              </label>
              <textarea
                id={`fr-${sessionId}`}
                value={note}
                maxLength={2000}
                rows={3}
                onChange={(e) => setNote(e.target.value)}
                placeholder="e.g. How did I handle the price objection around 4:10?"
                className="w-full rounded-lg border border-default bg-surface p-2 text-sm text-primary"
              />
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={sending || shut}
                  onClick={send}
                  className="rounded-lg bg-ember-400 px-3 py-1.5 text-xs font-semibold text-ink-950 disabled:opacity-60"
                >
                  {sending ? "Sending…" : held && !shut ? "Send request again anyway" : "Send request"}
                </button>
                <button type="button" onClick={() => setWriting(false)} className="rounded-lg px-3 py-1.5 text-xs text-muted hover:text-primary">
                  Cancel
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setWriting(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-default px-3 py-1.5 text-xs text-secondary hover:text-primary hover:border-strong"
            >
              <MessageSquarePlus className="h-3.5 w-3.5" aria-hidden />
              {latest ? "Ask for feedback again" : "Request feedback"}
            </button>
          )}
        </>
      )}
      {err && <p role="alert" className="text-xs text-amber-700 dark:text-amber-300">{err}</p>}
      {writing && heldLine && (
        <p role="alert" className="text-xs text-amber-700 dark:text-amber-300">
          {heldLine}
          {shut && (
            <>
              {" "}
              <button type="button" onClick={() => void recheck()} disabled={rechecking} className="underline disabled:opacity-50">
                {rechecking ? "Reading…" : "Try again"}
              </button>
            </>
          )}
        </p>
      )}
      {shownInfo && <p role="status" className="text-xs text-secondary">{shownInfo}</p>}
    </section>
  );
}
