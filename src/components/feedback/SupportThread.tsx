"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { sendJson } from "@/lib/http/fetchJson";
import { madeSincePress } from "@/lib/http/madeSincePress";
import { lostVerdict, startLostRun, type LostRun } from "@/lib/http/lostAnswer";
import { SUPPORT_STATUS_LABELS, SUPPORT_WRITE_MAX_S, type SupportEvent, type SupportStatus } from "@/lib/support/supportRequests";

/**
 * A support request's thread and the box that adds to it (C-COM-14, 2026-12-26). The filer replies with a note; EloState
 * support answers with a status, a note or both. Each press adds an entry, so a press with no answer reads the thread
 * back before anything is offered again: if the entry is there it is done; if the read fails, the button waits behind
 * Check again. A read that doesn't show it before the route could have finished (its maxDuration plus a margin) keeps the
 * button waiting too, since a slow save can still land; only after that is sending again offered (cross-exam round 50).
 * A send that worked but whose thread could not be read again says so, with a Try again that only reads, so the person
 * is never left with an empty box and no entry, which reads as "type it again".
 */

export function SupportThreadView({ events, sentAt, supportSide }: { events: SupportEvent[]; sentAt: string; supportSide: boolean }) {
  return (
    <ol className="space-y-1.5 text-xs" aria-label="Support thread">
      <li className="text-muted">Sent to EloState support · {new Date(sentAt).toLocaleString()}</li>
      {events.map((e, i) => (
        <li key={i} className={`rounded-lg border p-2 ${e.bySupport ? "border-brand/40 bg-brand/5" : "border-default bg-surface"}`}>
          <p className="text-[10px] font-semibold uppercase tracking-widest text-muted">
            {e.bySupport ? "EloState support" : supportSide ? "Customer" : "You"} · {new Date(e.at).toLocaleString()}
            {e.status ? ` · ${SUPPORT_STATUS_LABELS[e.status]}` : ""}
          </p>
          {e.note && <p className="mt-1 whitespace-pre-wrap text-secondary">{e.note}</p>}
        </li>
      ))}
    </ol>
  );
}

type Held = { note: string; status: SupportStatus | null; pressedAt: number; run: LostRun; read: "failed" | "running" | "absent"; still: boolean };

/** Whether the thread shows this press's entry. Pure, for tests. */
export function threadShows(events: SupportEvent[], h: { note: string; status: SupportStatus | null; pressedAt: number }, bySupport: boolean): boolean {
  return events.some((e) => e.bySupport === bySupport && e.note === h.note && e.status === h.status && madeSincePress(e.at, h.pressedAt) !== false);
}

export function SupportReplyBox({
  url,
  bySupport,
  statuses,
  readBack,
  onDone,
}: {
  url: string;
  bySupport: boolean;
  /** EloState support picks a status per press; the filer sends a note only. */
  statuses?: readonly SupportStatus[];
  /** The thread read again, or null when that read failed. */
  readBack: () => Promise<SupportEvent[] | null>;
  /** After an entry landed: the screen reads its thread again, and says whether that read worked. */
  onDone: () => Promise<boolean>;
}) {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [held, setHeld] = useState<Held | null>(null);
  // Sent, but the thread could not be read again: { still } after a Try again that failed too.
  const [unread, setUnread] = useState<{ still: boolean } | null>(null);

  // Held while the box still says what was sent and the read failed, or came too soon to mean it wasn't saved.
  const blocked = held !== null && held.read !== "absent" && held.note === note.trim();

  const landed = async (text: string) => {
    setHeld(null);
    setNote((v) => (v.trim() === text ? "" : v));
    setUnread((await onDone()) ? null : { still: false });
  };

  const settle = async (h: Omit<Held, "read" | "still">, events: SupportEvent[] | null, still = false) => {
    if (events === null) return setHeld({ ...h, read: "failed", still });
    if (threadShows(events, h, bySupport)) return landed(h.note);
    setHeld({ ...h, read: lostVerdict("none", h.run) === "running" ? "running" : "absent", still });
  };

  const reread = async () => {
    if (busy) return;
    setBusy(true);
    try {
      setUnread((await onDone()) ? null : { still: true });
    } finally {
      setBusy(false);
    }
  };

  const press = async (status: SupportStatus | null) => {
    const text = note.trim();
    if (busy || blocked || (!bySupport && text.length === 0) || (bySupport && status === null && text.length === 0)) return;
    const pressedAt = Date.now();
    const run = startLostRun(SUPPORT_WRITE_MAX_S, pressedAt);
    setBusy(true);
    setErr(null);
    setHeld(null);
    setUnread(null);
    try {
      const res = await sendJson(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(bySupport ? { note: text, ...(status ? { status } : {}) } : { note: text }) });
      if (res.ok) return await landed(text);
      if (res.unknown) return await settle({ note: text, status, pressedAt, run }, await readBack());
      setErr((res.j as { error?: string }).error ?? "Couldn't send it. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const recheck = async () => {
    if (!held || busy) return;
    setBusy(true);
    try {
      await settle({ note: held.note, status: held.status, pressedAt: held.pressedAt, run: held.run }, await readBack(), true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-2">
      <textarea
        value={note}
        onChange={(e) => setNote(e.currentTarget.value)}
        maxLength={4000}
        rows={3}
        aria-label={bySupport ? "Answer to the customer" : "Reply to EloState support"}
        placeholder={bySupport ? "What you found, what was done, or what you need from them (they see this)" : "Anything EloState support should know"}
        className="w-full rounded-lg border border-default bg-base px-2 py-1.5 text-xs text-primary"
      />
      <div className="flex flex-wrap items-center gap-2">
        {bySupport ? (
          <>
            {(statuses ?? []).map((s) => (
              <button key={s} type="button" disabled={busy || blocked} onClick={() => void press(s)} className="rounded-lg border border-default px-2.5 py-1 text-xs text-primary hover:border-brand/60 disabled:opacity-50">
                {SUPPORT_STATUS_LABELS[s]}
              </button>
            ))}
            <button type="button" disabled={busy || blocked || note.trim().length === 0} onClick={() => void press(null)} className="rounded-lg border border-default px-2.5 py-1 text-xs text-primary hover:border-brand/60 disabled:opacity-50">
              Note only
            </button>
          </>
        ) : (
          <button type="button" disabled={busy || blocked || note.trim().length === 0} onClick={() => void press(null)} className="rounded-lg bg-brand px-3 py-1.5 text-xs font-semibold text-black disabled:opacity-50">
            Send reply
          </button>
        )}
        {busy && <Loader2 className="h-3.5 w-3.5 animate-spin text-muted" aria-hidden />}
      </div>
      {err && <p role="alert" className="text-xs text-secondary">{err}</p>}
      {held?.read === "absent" && (
        <p role="alert" className="text-xs text-secondary">The server did not answer, and the request read again after it had time to finish does not show this, so it was not saved. Press again to send it.</p>
      )}
      {held?.read === "running" && (
        <p role="status" className="text-xs text-amber-700 dark:text-amber-300">
          The server did not answer, and the request read again does not show this yet. It may still be saving, so sending waits until Check again shows whether it landed.
          {held.still ? " It still does not show." : ""}{" "}
          <button type="button" onClick={() => void recheck()} disabled={busy} className="underline">Check again</button>
        </p>
      )}
      {unread && (
        <p role="status" className="text-xs text-amber-700 dark:text-amber-300">
          Sent. The thread could not be read again, so it is not shown here yet.{unread.still ? " It still did not load." : ""}{" "}
          <button type="button" onClick={() => void reread()} disabled={busy} className="underline">Try again</button>
        </p>
      )}
      {held?.read === "failed" && (
        <p role="status" className="text-xs text-amber-700 dark:text-amber-300">
          The server did not answer, so this may have been saved, and the request could not be read again. Sending waits until Check again reads it, so it is not added twice.
          {held.still ? " It still did not load." : ""}{" "}
          <button type="button" onClick={() => void recheck()} disabled={busy} className="underline">Check again</button>
        </p>
      )}
    </div>
  );
}
