"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { countOf } from "@/lib/format/countOf";
import LoadFailedLine from "@/components/ui/LoadFailedLine";
import { sendJson } from "@/lib/http/fetchJson";
import { useLatestOnly, SUPERSEDED } from "@/lib/hooks/useLatestOnly";
import { sameHidePhrase } from "@/lib/coach/remote/hidePhraseText";

/**
 * Remote Sales → Protection → Hide calls by phrase (0337, F33.8; company admins). A call whose transcript contains a
 * phrase is hidden from everyone but its rep and admins — the database refuses it. Adding a phrase checks the last 90
 * days of calls; retiring one stops new hides (calls already hidden stay hidden until an admin unhides them on the
 * call). The panel renders nothing for a non-admin (the route answers 403).
 */
type P = { id: string; phrase: string; hiding: number };
type H = { sessionId: string; label: string | null; startedAt: string | null; rep: string | null; phrases: string[] };

export function HidePhrasesPanel() {
  const [phrases, setPhrases] = useState<P[] | null>(null);
  const [calls, setCalls] = useState<H[]>([]);
  const [state, setState] = useState<"loading" | "hidden" | "failed" | "ok">("loading");
  const [text, setText] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  // Whether the line on screen is a failure or a warning (an alert) rather than news (a status) (sweep 2026-12-25).
  const [msgAlert, setMsgAlert] = useState(false);
  const [busy, setBusy] = useState(false);
  // An add whose answer was lost and that the list read again does not show: Add phrase waits until the phrase changes,
  // so one more press cannot add it twice; "Add it again anyway" is offered only when a read worked and showed it is not
  // there (sweep 2026-12-25). `read`: whether that read worked. A ref latch stops a double click before the re-render.
  const [unsure, setUnsure] = useState<{ phrase: string; read: boolean } | null>(null);
  const held = unsure !== null && text.trim() === unsure.phrase;
  const [heldSaid, setHeldSaid] = useState<string | null>(null);
  const addingRef = useRef(false);
  // A line whose re-read failed: it offers Try again, which reads the list again and keeps the box as it is.
  const [retry, setRetry] = useState<null | (() => Promise<unknown>)>(null);
  // What that line does with a read that works, so a read from the panel's own Try again settles it too (sweep 2026-12-25).
  const settleOnRead = useRef<null | ((read: P[]) => void)>(null);
  const beginLoad = useLatestOnly();
  // Resolves to the phrases read, null when the read failed, or SUPERSEDED when a newer read replaced it, so an older
  // read never puts a retired phrase back (sweep 2026-12-25). A failed read keeps the phrases on screen under a notice.
  const load = useCallback(async (): Promise<P[] | null | typeof SUPERSEDED> => {
    const isLatest = beginLoad();
    try {
      const r = await fetch("/api/coach/remote/hide-phrases", { cache: "no-store" });
      if (!isLatest()) return SUPERSEDED;
      if (r.status === 403) {
        setState("hidden");
        return null;
      }
      if (!r.ok) {
        setState("failed");
        return null;
      }
      const j = (await r.json()) as { phrases?: unknown; hiddenCalls?: H[] };
      if (!isLatest()) return SUPERSEDED;
      if (!Array.isArray(j.phrases)) throw new Error("bad shape");
      setPhrases(j.phrases as P[]);
      setCalls(j.hiddenCalls ?? []);
      setState("ok");
      return j.phrases as P[];
    } catch {
      if (!isLatest()) return SUPERSEDED;
      setState("failed");
      return null;
    }
  }, [beginLoad]);
  useEffect(() => {
    void load();
  }, [load]);
  if (state === "hidden") return null;
  // `onRead`: a line whose read failed settles through it once a read works, from its own Try again or the panel's.
  const say = (line: string, onRead: null | ((read: P[] | null) => void) = null, alert = false) => {
    setMsg(line || null);
    setMsgAlert(alert || onRead !== null);
    settleOnRead.current = onRead;
    setRetry(() =>
      onRead
        ? async () => {
            const read = await load();
            if (read === SUPERSEDED) return SUPERSEDED;
            onRead(read);
          }
        : null,
    );
  };
  // The panel's own Try again: a read that works also settles a line whose read failed (sweep 2026-12-25).
  const reload = async () => {
    const read = await load();
    if (Array.isArray(read)) settleOnRead.current?.(read);
    return read;
  };
  // The held line goes once the phrase changes: it is about the phrase sent, not the one in the box now.
  const shown = msg !== null && !(msg === heldSaid && !held) ? msg : null;
  // After an add with no answer, from what the list read again shows (null: the read failed). The box is cleared only
  // when it still holds the phrase sent and the list shows it; otherwise the phrase stays and Add phrase waits.
  // SUPERSEDED: a newer read took this one's place, so it says nothing about the list; the line asks to check the list
  // and holds Add, and its Try again reads (review round 42: it was taken as a failed read).
  const settleAdd = (sent: string, read: P[] | null | typeof SUPERSEDED): void => {
    if (Array.isArray(read) && read.some((p) => sameHidePhrase(p.phrase, sent))) {
      setUnsure(null);
      setText((t) => (t.trim() === sent ? "" : t));
      return say(`The server did not answer, but "${sent}" is on the list above.`);
    }
    const wasRead = Array.isArray(read);
    setUnsure({ phrase: sent, read: wasRead });
    const line = wasRead
      ? `The server did not answer, so "${sent}" may have been saved. The list above was read again and does not show it. Add it again anyway: if it was saved, it is not added twice.`
      : read === SUPERSEDED
        ? `The server did not answer, so "${sent}" may have been saved. Check the list above before adding the phrase again.`
        : `The server did not answer, so "${sent}" may have been saved, and the list could not be read again. Try again to read it before adding the phrase again.`;
    setHeldSaid(line);
    say(line, wasRead ? null : (again) => settleAdd(sent, again), true);
  };
  // After a refusal because another add of this phrase holds it (409): the list is read again, so the person sees
  // whether the phrase is there (review round 42).
  const settleHeldElsewhere = (sent: string, said: string, read: P[] | null | typeof SUPERSEDED): void => {
    if (Array.isArray(read) && read.some((p) => sameHidePhrase(p.phrase, sent))) {
      setText((t) => (t.trim() === sent ? "" : t));
      return say(`"${sent}" is on the list above.`);
    }
    if (read === null) return say(`${said} The list could not be read again. Try again to read it.`, (again) => settleHeldElsewhere(sent, said, again));
    say(said, null, true);
  };
  // After a Retire with no answer: the list is read again, and the line says whether that read worked. A second Retire
  // is harmless (the route takes a repeat), so nothing waits on it.
  // A read a newer one replaced says nothing either way: the line asks to check the list (review round 42).
  const settleRetire = (read: P[] | null | typeof SUPERSEDED): void =>
    Array.isArray(read)
      ? say("The server did not answer, so the phrase may have been retired. The list above was read again: check it.", null, true)
      : read === SUPERSEDED
        ? say("The server did not answer, so the phrase may have been retired. Check the list above.", null, true)
        : say("The server did not answer, so the phrase may have been retired, and the list could not be read again. Try again to read it.", settleRetire);
  const send = async (method: "POST" | "DELETE", body: unknown, done: (j: { checking?: number | null; existing?: boolean }) => string, sent?: string) => {
    setBusy(true);
    say("");
    try {
      // sendJson never throws: no answer, or a gateway page or a timeout with no sentence, comes back `unknown`.
      const r = await sendJson("/api/coach/remote/hide-phrases", { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const j = r.j as { error?: string; checking?: number | null; existing?: boolean };
      if (r.unknown) {
        const got = await load();
        return sent !== undefined ? settleAdd(sent, got) : settleRetire(got);
      }
      if (r.status === 409 && sent !== undefined && typeof j.error === "string") return settleHeldElsewhere(sent, j.error, await load());
      if (!r.ok) return say(j.error ?? "That didn't work.", null, true);
      say(done(j));
      if (sent !== undefined) {
        setUnsure(null);
        // `sent`: only a box still holding the phrase posted is cleared, so words typed while it saved (or anything typed
        // before a Retire) stay (supervisor round 36).
        setText((t) => (t.trim() === sent ? "" : t));
      }
      await load();
    } finally {
      setBusy(false);
    }
  };
  const add = async (anyway = false) => {
    const sent = text.trim();
    if (sent.length < 3 || addingRef.current || (held && !anyway)) return;
    addingRef.current = true;
    try {
      await send(
        "POST",
        { phrase: sent },
        (j) =>
          j.existing
            ? `"${sent}" is already on the list above.`
            : j.checking == null
              ? "Added. New calls are checked as they come in, but recent calls couldn't be checked."
              : `Added. Checking the last ${countOf(j.checking, "call")} for it now; new calls are checked as they come in.`,
        sent,
      );
    } finally {
      addingRef.current = false;
    }
  };
  return (
    <section className="rounded-xl border border-default bg-surface p-4" aria-label="Hide calls by phrase">
      <h3 className="text-sm font-semibold text-primary">Hide calls by phrase</h3>
      <p className="mt-1 text-xs text-muted">
        A call that contains one of these phrases is hidden from everyone except its rep and company admins — managers and
        teammates can&apos;t open it, and it leaves lists, search and the library. Nothing is deleted; an admin can unhide a
        call from its page.
      </p>
      {/* A reload after a change that fails keeps the phrases on screen and says so (2026-12-24 sweep). */}
      {state === "failed" && phrases !== null && (
        <LoadFailedLine onRetry={reload} className="mt-2 text-xs text-muted">
          Couldn&apos;t refresh the hide phrases. What is shown is from the last load and may be out of date.
        </LoadFailedLine>
      )}
      {state === "loading" ? (
        <p className="mt-2 text-xs text-muted">Loading…</p>
      ) : state === "failed" && phrases === null ? (
        <LoadFailedLine onRetry={reload} className="mt-2 text-xs text-muted">Couldn&apos;t load hide phrases.</LoadFailedLine>
      ) : phrases && phrases.length > 0 ? (
        <ul className="mt-2 space-y-1 text-xs">
          {phrases.map((p) => (
            <li key={p.id} className="flex items-center gap-2">
              <span className="text-primary">&ldquo;{p.phrase}&rdquo;</span>
              <span className="text-muted">· hiding {p.hiding} {p.hiding === 1 ? "call" : "calls"}</span>
              <button type="button" disabled={busy} onClick={() => void send("DELETE", { phraseId: p.id }, () => `"${p.phrase}" retired: no new calls will be hidden by it.`)} className="ml-auto text-secondary hover:text-primary">
                Retire
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-2 text-xs text-secondary">No phrases yet.</p>
      )}
      {calls.length > 0 && (
        <details className="mt-3 text-xs">
          <summary className="cursor-pointer text-secondary hover:text-primary">Hidden calls ({calls.length})</summary>
          <ul className="mt-1 space-y-1">
            {calls.map((c) => (
              <li key={c.sessionId}>
                <a href={`/dashboard/remote-sales/calls/${encodeURIComponent(c.sessionId)}`} className="text-primary underline-offset-2 hover:underline">
                  {c.label ?? "Call"}
                </a>
                <span className="text-muted">
                  {" "}
                  · {c.rep ?? "a rep"}
                  {c.startedAt ? ` · ${new Date(c.startedAt).toLocaleDateString()}` : ""} · {c.phrases.map((p) => `“${p}”`).join(", ")}
                </span>
              </li>
            ))}
          </ul>
          <p className="mt-1 text-muted">Open a call to unhide it.</p>
        </details>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        <input value={text} onChange={(e) => setText(e.currentTarget.value)} maxLength={120} placeholder="e.g. this is a personal call" aria-label="Phrase" className="min-w-0 flex-1 rounded-lg border border-default bg-base px-2 py-1 text-xs text-primary" />
        <button type="button" disabled={busy || held || text.trim().length < 3} onClick={() => void add()} className="rounded-lg bg-brand px-2.5 py-1 text-xs font-semibold text-black disabled:opacity-50">
          Add phrase
        </button>
        {/* Offered only after a read that worked and did not show it: the route answers a repeat with the phrase it has. */}
        {held && unsure?.read && (
          <button type="button" disabled={busy} onClick={() => void add(true)} className="rounded-lg border border-default px-2.5 py-1 text-xs text-primary disabled:opacity-50">
            Add it again anyway
          </button>
        )}
      </div>
      {shown && retry ? (
        <LoadFailedLine onRetry={retry} className="mt-2 text-xs text-secondary">{shown}</LoadFailedLine>
      ) : shown ? (
        <p role={msgAlert ? "alert" : "status"} className="mt-2 text-xs text-secondary">{shown}</p>
      ) : null}
      {/* Another line took the held line's place: the reason stays while the box holds the phrase, and its way out is a
          read that works, never changing the phrase (sweep 2026-12-25: the person may want the same phrase). */}
      {held && unsure && msg !== heldSaid &&
        (unsure.read ? (
          <p role="alert" className="mt-2 text-xs text-amber-700 dark:text-amber-300">
            This phrase may have been saved already, but the list read again did not show it. Press Add it again anyway to add it.
          </p>
        ) : (
          <LoadFailedLine
            onRetry={async () => {
              const read = await load();
              if (read === SUPERSEDED) return SUPERSEDED;
              settleAdd(unsure.phrase, read);
            }}
            className="mt-2 text-xs text-amber-700 dark:text-amber-300"
          >
            This phrase may have been saved already, and the list could not be read again. Add phrase waits until Try again reads it.
          </LoadFailedLine>
        ))}
    </section>
  );
}
