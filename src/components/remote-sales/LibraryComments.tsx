"use client";

import { sendJson } from "@/lib/http/fetchJson";
import { heldIn } from "@/lib/care/sendReadBack";
import { useEffect, useState } from "react";

/**
 * Teammates comment on a call in the Library (gap C-ENAB-41, "review and comment on each others' calls"; founder
 * revision 2026-12-13: "learn from other reps"). Read and written through /api/coach/remote/library/[itemId]/comments,
 * which allows exactly who may play the item. A comment is said once — there is no edit or delete — so the box says so.
 */
type Comment = { id: string; body: string; createdAt: string; author: string; mine: boolean; atMs?: number | null };
const MAX = 1000;
const when = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
};

/** m:ss of a moment in the call. */
const mmss = (ms: number) => {
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

/**
 * C-ENAB-41 (0548): a comment can point at a moment of the call. The moment is on the call's clock (a clip's start and
 * end are too); a clip-only recording starts at the clip, so its player time is offset by the clip's start. The item's
 * player is the <audio> in its own list row.
 */
type Clip = { startMs: number; endMs: number } | null;
const playerOf = (itemId: string) => document.querySelector<HTMLAudioElement>(`#library-item-${CSS.escape(itemId)} audio`);
export function callMsNow(audio: HTMLAudioElement | null, clip: Clip, clipOnly: boolean): number | null {
  if (!audio || !(audio.currentTime > 0)) return null;
  const ms = Math.round(audio.currentTime * 1000) + (clipOnly && clip ? clip.startMs : 0);
  return clip ? Math.min(clip.endMs, Math.max(clip.startMs, ms)) : ms;
}

export function LibraryComments({ itemId, clip = null, clipOnly = false }: { itemId: string; clip?: Clip; clipOnly?: boolean }) {
  const [atMs, setAtMs] = useState<number | null>(null);
  const [noMoment, setNoMoment] = useState(false);
  const playFrom = (ms: number) => {
    const a = playerOf(itemId);
    if (!a) return;
    a.currentTime = Math.max(0, (ms - (clipOnly && clip ? clip.startMs : 0)) / 1000);
    void a.play().catch(() => {});
  };
  const [open, setOpen] = useState(false);
  const [list, setList] = useState<Comment[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  // Words whose post got no answer (cross-exam round 32). Only the very words sent are held: an added line frees it
  // (supervisor round 33). `before`: the ids of the comments on screen at the press (the box only shows once they are
  // read). `read`: "absent" (a read that worked does not show them) offers Post again anyway; "failed" keeps Post off
  // until Try again reads the comments (sweep 2026-12-25: the only way out was to change the words). `still`: a Try
  // again whose read failed again, so its line says so (review round 42).
  const [unsure, setUnsure] = useState<{ text: string; before: Set<string>; read: "absent" | "failed"; still: boolean } | null>(null);
  const held = heldIn(draft, unsure?.text ?? null) === "whole";
  const shut = held && unsure?.read === "failed";
  // News, not a failure: a comment found posted, so it is a status (sweep 2026-12-25; it was an alert).
  const [info, setInfo] = useState<string | null>(null);
  const [retrying, setRetrying] = useState(false);
  const readComments = () =>
    fetch(`/api/coach/remote/library/${itemId}/comments`)
      .then(async (x) => (x.ok ? ((await x.json()) as { comments?: unknown }).comments : null))
      .then((c) => (Array.isArray(c) ? (c as Comment[]) : null))
      .catch(() => null);
  // Only a box still holding what was sent is cleared: words typed while it posted are the next comment.
  const clearSent = (text: string) => {
    setUnsure((u) => (u?.text === text ? null : u));
    setDraft((d) => (d.trim() === text ? "" : d));
    setAtMs(null);
  };
  // What a read that worked says about words whose post got no answer: a comment of mine with these words that was not
  // on screen at the press is this one; one that was is an earlier one.
  const settle = (h: { text: string; before: Set<string> }, fresh: Comment[]) => {
    setList(fresh);
    if (fresh.some((c) => c.mine && c.body.trim() === h.text && !h.before.has(c.id))) {
      clearSent(h.text);
      return setInfo("The server did not answer, but the comment was posted. It is in the comments above.");
    }
    setUnsure({ ...h, read: "absent", still: false });
  };
  const runRetry = async () => {
    const h = unsure;
    if (!h || retrying) return;
    setRetrying(true);
    try {
      const again = await readComments();
      if (!again) return setUnsure({ ...h, still: true });
      settle(h, again);
    } finally {
      setRetrying(false);
    }
  };

  useEffect(() => {
    if (!open || list) return;
    let live = true;
    setFailed(false);
    fetch(`/api/coach/remote/library/${itemId}/comments`)
      .then(async (r) => {
        if (!r.ok) throw new Error(String(r.status));
        const w = (await r.json()) as { comments?: unknown };
        if (!Array.isArray(w.comments)) throw new Error("bad shape");
        return w.comments as Comment[];
      })
      .then((c) => { if (live) setList(c); })
      .catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [open, list, itemId]);

  const send = async () => {
    const text = draft.trim();
    if (!text || text.length > MAX || saving || shut) return;
    const before = new Set((list ?? []).map((c) => c.id));
    setSaving(true);
    setSaveError(null);
    setInfo(null);
    const r = await sendJson(`/api/coach/remote/library/${itemId}/comments`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(atMs === null ? { body: text } : { body: text, atMs }),
    });
    const w = r.j as { comment?: Comment; error?: string };
    // A saved comment whose answer was cut off: it posted, so the box clears and the comments are read again to show it.
    if (r.ok && !w?.comment) {
      clearSent(text);
      const fresh = await readComments();
      setSaving(false);
      if (fresh) return setList(fresh);
      return setInfo("Posted. The comments could not be read again, so it is not shown yet.");
    }
    // No answer: it may be in the list, and sending again posted it twice (round 30 sweep). The comments are read again
    // and the words kept: a read that worked settles it, a failed one holds Post until Try again reads them.
    if (r.unknown) {
      const fresh = await readComments();
      setSaving(false);
      if (fresh) return settle({ text, before }, fresh);
      return setUnsure({ text, before, read: "failed", still: false });
    }
    setSaving(false);
    if (!r.ok) {
      setSaveError(w?.error ?? "The comment couldn't be saved.");
      return;
    }
    const added = w.comment as Comment;
    setList((l) => [...(l ?? []), added]);
    clearSent(text);
  };
  const heldLine =
    !held || !unsure
      ? null
      : unsure.read === "absent"
        ? "The server did not answer, and the comments read again do not show this comment, so it probably was not posted. Press Post again anyway to post it."
        : "The server did not answer, so the comment may have been posted, and the comments could not be read again. Press Try again to read them; Post waits until then, so it is not posted twice." +
          (unsure.still ? " It still did not load." : "");

  const count = list?.length ?? 0;
  return (
    <div className="mt-1">
      <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} className="text-brand hover:underline">
        {open ? "Hide comments" : list ? `Comments (${count})` : "Comments"}
      </button>
      {open && (
        <div className="mt-1.5 space-y-1.5 rounded-lg border border-default bg-base p-2">
          {!list && !failed && <p className="text-muted">Loading…</p>}
          {failed && <p role="alert" className="text-amber-700 dark:text-amber-400">The comments couldn&apos;t be loaded.</p>}
          {list && list.length === 0 && <p className="text-muted">No comments yet. Say what worked, or what you would try.</p>}
          {list?.map((c) => (
            <div key={c.id} className="leading-snug">
              <p className="text-muted">
                <span className="font-semibold text-secondary">{c.mine ? "You" : c.author}</span>
                {when(c.createdAt) && <span> · {when(c.createdAt)}</span>}
                {typeof c.atMs === "number" && (
                  <>
                    {" · "}
                    <button type="button" onClick={() => playFrom(c.atMs!)} aria-label={`Play from ${mmss(c.atMs)}`} className="font-semibold text-brand hover:underline">
                      at {mmss(c.atMs)}
                    </button>
                  </>
                )}
              </p>
              <p className="whitespace-pre-wrap text-primary">{c.body}</p>
            </div>
          ))}
          {list && (
            <form
              onSubmit={(e) => { e.preventDefault(); void send(); }}
              className="space-y-1 border-t border-default pt-1.5"
            >
              <label className="sr-only" htmlFor={`comment-${itemId}`}>Add a comment</label>
              <textarea
                id={`comment-${itemId}`}
                value={draft}
                maxLength={MAX}
                rows={2}
                onChange={(e) => setDraft(e.target.value)}
                placeholder="Add a comment for the rep and the team"
                className="w-full rounded-md border border-default bg-surface p-1.5 text-primary"
              />
              <div className="flex flex-wrap items-center gap-2">
                {atMs === null ? (
                  <button
                    type="button"
                    onClick={() => {
                      const now = callMsNow(playerOf(itemId), clip, clipOnly);
                      setNoMoment(now === null);
                      setAtMs(now);
                    }}
                    className="text-brand hover:underline"
                  >
                    Pin to the moment playing
                  </button>
                ) : (
                  <span className="text-secondary">
                    At {mmss(atMs)}{" "}
                    <button type="button" onClick={() => setAtMs(null)} aria-label="Remove the moment" className="text-muted hover:text-primary">×</button>
                  </span>
                )}
                {noMoment && atMs === null && <span className="text-muted">Play the recording first, then pin the moment.</span>}
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-muted">Comments can&apos;t be edited or deleted once posted.</span>
                <button type="submit" disabled={saving || shut || draft.trim().length === 0} className="rounded-lg bg-brand px-2 py-1 font-semibold text-black disabled:opacity-50">
                  {saving ? "Posting…" : held && !shut ? "Post again anyway" : "Post"}
                </button>
              </div>
              {saveError && <p role="alert" className="text-amber-700 dark:text-amber-400">{saveError}</p>}
              {heldLine && (
                <p role="alert" className="text-amber-700 dark:text-amber-400">
                  {heldLine}
                  {shut && (
                    <>
                      {" "}
                      <button type="button" onClick={() => void runRetry()} disabled={retrying} className="underline disabled:opacity-50">
                        {retrying ? "Reading…" : "Try again"}
                      </button>
                    </>
                  )}
                </p>
              )}
              {info && !heldLine && <p role="status" className="text-secondary">{info}</p>}
            </form>
          )}
        </div>
      )}
    </div>
  );
}
