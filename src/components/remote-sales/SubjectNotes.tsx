"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import LoadFailedLine from "@/components/ui/LoadFailedLine";
import { sendJson } from "@/lib/http/fetchJson";
import { madeSincePress } from "@/lib/http/madeSincePress";

/**
 * Notes on a deal or a contact (0464; Gong gaps C-DEAL-09, C-ACCT-18). Everyone who can see the deal or contact reads
 * and adds notes; a note's author can take it off. Append-only: nothing is edited, a correction is a new note. The box
 * says who reads them before anyone types, and that a customer's erasure blanks notes that name them.
 */
type Note = { id: number; body: string; byName: string; at: string; mine: boolean };

export function SubjectNotes({ subject, id }: { subject: "deal" | "contact" | "account"; id: string }) {
  const [notes, setNotes] = useState<Note[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const load = useCallback(async (): Promise<Note[] | null> => {
    setFailed(false);
    try {
      const r = await fetch(`/api/coach/remote/notes?subject=${subject}&id=${id}`, { cache: "no-store" });
      if (!r.ok) throw new Error(String(r.status));
      const j = (await r.json()) as { notes?: unknown };
      if (!Array.isArray(j.notes)) throw new Error("shape");
      setNotes(j.notes as Note[]);
      return j.notes as Note[];
    } catch {
      setFailed(true);
      return null;
    }
  }, [subject, id]);
  // A note whose save got no answer (supervisor round 33). The notes are read again: "absent" (the read worked and does
  // not show it) offers Add note again anyway; "failed" keeps Add note off until Try again reads them (sweep
  // 2026-12-25: the only way out was to change the words, and the person may want the same words). `before`: the ids
  // listed before the press, or null when the list never loaded; then a note counts only by its time, and one whose
  // time cannot be read is "unclear": it may be this press or an earlier one. `still`: a Try again that failed again.
  type Held = { body: string; before: Set<number> | null; pressedAt: number; read: "absent" | "unclear" | "failed"; still: boolean };
  const [unsure, setUnsure] = useState<Held | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const held = unsure !== null && draft.trim() === unsure.body;
  const shut = held && unsure?.read === "failed";
  const retryingRef = useRef(false);
  const [retrying, setRetrying] = useState(false);
  const writingRef = useRef(false);
  useEffect(() => {
    setNotes(null);
    void load();
  }, [load]);

  const send = async (payload: Record<string, unknown>): Promise<{ ok: boolean; unknown: boolean; read: Note[] | null }> => {
    setBusy(true);
    setErr(null);
    try {
      // sendJson (review 2026-12-20): a dropped connection is a message, not an unhandled rejection that showed nothing.
      const r = await sendJson("/api/coach/remote/notes", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
      const j = r.j as { error?: string };
      if (!r.ok) {
        const read = r.unknown ? await load() : null;
        setErr(j.error ?? "Couldn't save that.");
        return { ok: false, unknown: r.unknown, read };
      }
      return { ok: true, unknown: false, read: await load() };
    } finally {
      setBusy(false);
    }
  };
  // Only a box still holding the note sent is cleared: words typed while it saved stay (supervisor round 33).
  const clearSent = (body: string) => {
    setUnsure(null);
    setDraft((d) => (d.trim() === body ? "" : d));
  };
  // What a read that worked says about a note whose save got no answer (sweep 2026-12-25): one of mine with these words
  // that was not listed before the press is this one. When the list from before never loaded, a note made since the
  // press is this one, one made before it is not, and one whose time cannot be read may be either.
  const settle = (h: Omit<Held, "read" | "still">, read: Note[]) => {
    const same = read.filter((n) => n.mine && n.body.trim() === h.body && (h.before === null || !h.before.has(n.id)));
    const since = same.map((n) => (h.before === null ? madeSincePress(n.at, h.pressedAt) : true));
    if (since.includes(true)) {
      clearSent(h.body);
      return setInfo("The server did not answer, but the note was added. It is in the notes below.");
    }
    setUnsure({ ...h, read: since.includes(null) ? "unclear" : "absent", still: false });
  };
  const recheck = async () => {
    const h = unsure;
    if (!h || retryingRef.current) return;
    retryingRef.current = true;
    setRetrying(true);
    try {
      const read = await load();
      if (!read) return setUnsure({ ...h, still: true });
      settle(h, read);
    } finally {
      retryingRef.current = false;
      setRetrying(false);
    }
  };
  const write = async (body: string) => {
    if (shut || writingRef.current) return;
    writingRef.current = true;
    const before = notes ? new Set(notes.map((n) => n.id)) : null;
    const pressedAt = Date.now();
    setInfo(null);
    try {
      const r = await send({ action: "write", subject, id, body });
      if (r.ok) return clearSent(body);
      if (!r.unknown) return;
      // No answer: the note may have been added. A read that worked settles it; a failed read holds Add note.
      setErr(null);
      if (!r.read) return setUnsure({ body, before, pressedAt, read: "failed", still: false });
      settle({ body, before, pressedAt }, r.read);
    } finally {
      writingRef.current = false;
    }
  };
  const heldLine =
    !held || !unsure
      ? null
      : unsure.read === "absent"
        ? "The server did not answer, and the notes read again do not show this note, so it probably did not go through. Press Add note again anyway to add it."
        : unsure.read === "unclear"
          ? "The server did not answer. The notes read again show a note of yours with these words, but it may be an earlier one: check the notes below, and press Add note again anyway only if it is not this one."
          : "The server did not answer, so this note may have gone through, and the notes could not be read again. Add note waits until Try again reads them, so it is not added twice." +
            (unsure.still ? " It still did not load." : "");
  const who = subject === "deal" ? "this deal" : subject === "account" ? "this account" : "this contact";

  return (
    <div className="space-y-2 text-xs">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const body = draft.trim();
          if (body) void write(body);
        }}
        className="space-y-1"
      >
        <textarea
          value={draft}
          onChange={(e) => setDraft(e.currentTarget.value)}
          maxLength={2000}
          rows={3}
          aria-label={`Note on ${who}`}
          placeholder={`Add a note on ${who}`}
          className="w-full rounded-lg border border-default bg-base px-2 py-1 text-xs text-primary"
        />
        <div className="flex items-center justify-between gap-2">
          <p className="text-[10px] text-muted">Everyone who can see {who} reads its notes. A customer&apos;s erasure blanks notes that name them.</p>
          <button type="submit" disabled={busy || shut || !draft.trim()} className="rounded-lg bg-brand px-2 py-1 text-[11px] font-semibold text-white disabled:opacity-50">
            {busy ? "Saving…" : held && !shut ? "Add note again anyway" : "Add note"}
          </button>
        </div>
        {err && <p role="alert" className="text-[11px] text-amber-700 dark:text-amber-300">{err}</p>}
        {heldLine && (
          <p role="alert" className="flex flex-wrap items-center gap-2 text-[11px] text-amber-700 dark:text-amber-300">
            <span>{heldLine}</span>
            {shut && (
              <button type="button" disabled={retrying} onClick={() => void recheck()} className="rounded-lg border border-default px-2 py-0.5 text-primary disabled:opacity-60">
                {retrying ? "Trying…" : "Try again"}
              </button>
            )}
          </p>
        )}
        {info && !heldLine && <p role="status" className="text-[11px] text-secondary">{info}</p>}
      </form>
      {failed && notes !== null && !shut && (
        <LoadFailedLine onRetry={() => load()} className="text-amber-700 dark:text-amber-300">The last refresh did not finish. What is shown is from the last load and may be out of date.</LoadFailedLine>
      )}
      {failed && notes === null ? (
        <LoadFailedLine onRetry={() => load()} className="text-secondary">Couldn&apos;t load the notes.</LoadFailedLine>
      ) : notes === null ? (
        <p className="flex items-center gap-2 text-muted"><Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> Loading notes…</p>
      ) : notes.length === 0 ? (
        <p className="text-secondary">No notes yet.</p>
      ) : (
        <ul className="space-y-1.5">
          {notes.map((n) => (
            <li key={n.id} className="rounded-lg border border-default bg-surface px-2 py-1.5">
              <p className="whitespace-pre-wrap text-primary">{n.body}</p>
              <p className="mt-0.5 flex items-center gap-2 text-[10px] text-muted">
                {n.mine ? "You" : n.byName} · {new Date(n.at).toLocaleString()}
                {n.mine && (
                  <button type="button" disabled={busy} onClick={() => void send({ action: "remove", noteId: n.id })} className="underline-offset-2 hover:text-primary hover:underline">
                    Remove
                  </button>
                )}
              </p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
