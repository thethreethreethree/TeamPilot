"use client";

import { CALL_COMMENTS_CHANGED } from "@/lib/coach/remote/callCommentsEvent";
import Link from "next/link";
import { splitTags } from "@/lib/coach/remote/commentTags";
import { useCallback, useEffect, useRef, useState } from "react";
import LoadFailedLine from "@/components/ui/LoadFailedLine";
import { MessageSquare, Send } from "lucide-react";
import { useIsSalesCoachManager, useCurrentUserRole, isCompanyAdminRole } from "@/lib/hooks/useCurrentUserRole";
import type { KeyMoment } from "@/lib/coach/recordings/keyMoments";
import { momentLabel } from "@/lib/coach/recordings/momentLabel";
import { namingSignedOut } from "@/lib/http/signedOut";
import { answerMayHaveLanded } from "@/lib/http/fetchJson";
import { heldIn } from "@/lib/care/sendReadBack";

// Said after a comment or reply got no answer. Which one depends on whether the comments were then read again: a failed
// read leaves the old list on screen, and "they were read again" would send the person to check it and press again.
const COMMENT_NO_ANSWER =
  "The server did not answer, so the comment may have been saved. The comments were read again: check them before saving it again.";
const COMMENT_NO_ANSWER_UNREAD =
  "The server did not answer, so the comment may have been saved, and the comments could not be read again. Press Try again to read them, and check them before saving it again.";
/**
 * For a screen that asks this panel to read again (a transcript line's comment) but cannot learn whether that read
 * worked: it says to check, and makes no claim that anything was read.
 */
export const COMMENT_NO_ANSWER_UNCHECKED =
  "The server did not answer, so the comment may have been saved. Check the call's comments in a moment, then change the words to save it again.";
const REPLY_NO_ANSWER =
  "The server did not answer, so the reply may have been saved. The thread was read again: check it, then change the words to send it again.";
const REPLY_NO_ANSWER_UNREAD =
  "The server did not answer, so the reply may have been saved, and the thread could not be read again. Press Try again to read it, then change the words to send it again.";
// Said after COMMENT_NO_ANSWER here, where the Save buttons wait until the words change (cross-exam round 32).
const CHANGE_TO_SAVE = " Change the words to save it again.";

/**
 * Comments on a Remote Sales call (gap found in the 2026-11-22 Gong re-grade, F9.8 / F16.4).
 *
 * WHY THIS EXISTS. Manager comments (with @mentions and who-can-read, 0293/0296) were written only from Coach
 * Assessment → Recordings, which lists in-person calls since the Remote Sales separation (0301). A rep's feedback
 * request on a phone/video call lands in the Coaching inbox, which says the manager answers "on the call" — and the
 * call page had no comment box. A request could not be answered that way. This puts the same comment on the call.
 *
 * ONE WRITER, ONE READER (§2.2): it posts to /api/coach/sales-session/pitch-recordings/comment (the only writer; it
 * stamps the author, checks the reporting tree and the mentions) and reads back from GET …/comment?sessionId=…, whose
 * rows are what recording_comments' RLS lets this viewer see (a rep sees only sent comments on their own call). No
 * second copy of "who may read this".
 * A comment goes on the call's score when this viewer can see one, and on the call itself when there is none (0468,
 * C-CI-28) — most calls are not scored, and before 0468 they could take no comment at all.
 */
type Person = { id: string; name: string };

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
/** "1:05" or "65" → 65 seconds; null when it isn't a time. */
export function parseClock(v: string): number | null {
  const t = v.trim();
  if (!t) return 0;
  const m = /^(\d{1,3}):([0-5]\d)$/.exec(t);
  if (m) return Number(m[1]) * 60 + Number(m[2]);
  return /^\d{1,5}$/.test(t) ? Number(t) : null;
}

export function RemoteCallComments({ sessionId, onSeek }: { sessionId: string; onSeek?: (s: number) => void }) {
  const scManager = useIsSalesCoachManager();
  const role = useCurrentUserRole();
  const isManager = scManager || isCompanyAdminRole(role);
  // undefined while loading; pitchId null = the call has no score this viewer can see, so a comment names the call.
  const [call, setCall] = useState<{ pitchId: string | null; repId: string } | undefined>(undefined);
  const [comments, setComments] = useState<KeyMoment[] | null>(null);
  const [viewerId, setViewerId] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  // Resolves to the comments read, or null when the read failed. A failed read keeps the comments on screen under a
  // notice. The held lines below look in what was read for the words they hold (sweep 2026-12-25).
  const load = useCallback(async (): Promise<KeyMoment[] | null> => {
    try {
      const d = await fetch(`/api/coach/sales-session/pitch-recordings/comment?sessionId=${encodeURIComponent(sessionId)}`, { cache: "no-store" });
      if (!d.ok) throw new Error(String(d.status));
      const j = (await d.json()) as { moments?: KeyMoment[]; viewerId?: string; pitchId?: string | null; repId?: string };
      const read = (j.moments ?? []).filter((m) => m.kind === "comment");
      setCall({ pitchId: j.pitchId ?? null, repId: j.repId ?? "" });
      setComments(read);
      setViewerId(j.viewerId ?? null);
      setFailed(false);
      return read;
    } catch {
      setFailed(true);
      return null;
    }
  }, [sessionId]);

  useEffect(() => {
    void load();
    // A comment left on a transcript line (SessionTranscript) shows here at once.
    const on = () => void load();
    window.addEventListener(CALL_COMMENTS_CHANGED, on);
    return () => window.removeEventListener(CALL_COMMENTS_CHANGED, on);
  }, [load]);

  // Nothing to say to a rep with no comments: an empty panel on every call trains them to stop looking.
  if (!isManager && (!comments || comments.length === 0)) return null;

  return (
    <section className="rounded-xl border border-default bg-surface p-4" aria-label="Comments on this call">
      <h3 className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted">
        <MessageSquare className="h-3.5 w-3.5" aria-hidden />
        {isManager ? "Comments" : "From your manager"}
      </h3>
      {failed && call === undefined ? (
        <LoadFailedLine onRetry={() => load()} className="text-xs text-muted">Couldn&apos;t load the comments on this call.</LoadFailedLine>
      ) : call === undefined ? (
        <p className="text-xs text-muted">Loading…</p>
      ) : (
        <>
          {/* A refresh after a reply or an edit that fails keeps the comments already on screen and says so. */}
          {failed && <LoadFailedLine onRetry={() => load()} className="mb-2 text-xs text-amber-700 dark:text-amber-300">The last refresh did not finish. What is shown is from the last load and may be out of date.</LoadFailedLine>}
          {comments && comments.length > 0 ? (
            <ul className="space-y-2">
              {threads(comments).map(({ c, replies }) => (
                <CommentItem key={c.id} c={c} mine={isManager && !!viewerId && c.authorId === viewerId} onSeek={onSeek} onChanged={() => void load()}>
                  {/* 0467 (C-CI-28): the thread — replies in order, then a reply box for anyone who can read it. */}
                  {replies.length > 0 && (
                    <ul className="mt-2 space-y-1.5 border-l-2 border-default pl-3" aria-label="Replies">
                      {replies.map((r) => (
                        <CommentItem key={r.id} c={r} mine={!!viewerId && r.authorId === viewerId} reply onChanged={() => void load()} />
                      ))}
                    </ul>
                  )}
                  <ReplyBox commentId={c.id} onSaved={load} readFailed={failed} comments={comments} viewerId={viewerId} />
                </CommentItem>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-secondary">No comments on this call yet.</p>
          )}
          {isManager && <Composer pitchId={call.pitchId} sessionId={sessionId} repId={call.repId} viewerId={viewerId} onSaved={load} readFailed={failed} comments={comments} />}
        </>
      )}
    </section>
  );
}

// onSaved reads the comments again. readFailed: whether the latest read of the comments failed, so a held line says
// "could not be read again" only while that is still true; a Try again that works turns it (cross-exam round 36, D5).
// comments: the comments on screen, so a held comment found in a later read as a new one of mine is known to be saved.
function Composer({ pitchId, sessionId, repId, viewerId, onSaved, readFailed, comments }: { pitchId: string | null; sessionId: string; repId: string; viewerId: string | null; onSaved: () => Promise<KeyMoment[] | null> | void; readFailed: boolean; comments: KeyMoment[] | null }) {
  const [text, setText] = useState("");
  const [at, setAt] = useState("0:00");
  const [visibility, setVisibility] = useState<"everyone" | "named" | "only_me">("everyone");
  const [mentions, setMentions] = useState<string[]>([]);
  const [people, setPeople] = useState<Person[] | null>(null);
  // A failed teammate read hid the mention list with no word, so "Only the people I mention" named nobody (review 2026-12-17).
  const [peopleFailed, setPeopleFailed] = useState(false);
  // Try again reads the team once more and keeps the comment being written (2026-12-24 sweep: it said to reload).
  const [peopleTry, setPeopleTry] = useState(0);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  // Words whose save got no answer: both Save buttons wait until they change, so one press never posts them twice and
  // tells the rep twice (cross-exam round 32, as the chat composer does). Held on the words alone, as RecordingsTab
  // holds: nudging the At time (1:05 to 1:06) would otherwise free the same words to post twice (cross-exam round 36,
  // D4). These boxes never put words back above newer typing, so only the very words sent are held: an added line
  // frees it (supervisor round 33).
  const [unsure, setUnsure] = useState<string | null>(null);
  // Whether the no-answer line is the one on screen; its "read again" part comes from readFailed now, never a sentence
  // stored when the hold began (cross-exam round 36, D5).
  const [heldLineOn, setHeldLineOn] = useState(false);
  const atS = parseClock(at);
  const held = heldIn(text, unsure) === "whole";
  const heldLine = (readFailed ? COMMENT_NO_ANSWER_UNREAD : COMMENT_NO_ANSWER) + CHANGE_TO_SAVE;
  const heldLineShown = said === null && heldLineOn;
  // The words held and the comments on screen when they were sent: Try again on the held line reads the comments in
  // place, where reloading the page threw away the held words (sweep 2026-12-25).
  const pending = useRef<{ sent: string; before: Set<string> } | null>(null);
  const [retrying, setRetrying] = useState(false);
  const [commentRetryFailedAgain, setCommentRetryFailedAgain] = useState(false);
  // A comment new since the press, by me, with these words, means it was saved: the box clears if it still holds them.
  const foundSaved = (p: { sent: string; before: Set<string> }, read: KeyMoment[]) => {
    if (!read.some((c) => !p.before.has(c.id) && !c.parentId && !!viewerId && c.authorId === viewerId && (c.detail ?? "").trim() === p.sent)) return false;
    pending.current = null;
    setUnsure((u) => (u === p.sent ? null : u));
    setText((t) => (t.trim() === p.sent ? "" : t));
    setMentions([]);
    setHeldLineOn(false);
    setSaid("The server did not answer, but the comment was saved. It is in the comments above.");
    return true;
  };
  const runRetry = async () => {
    const p = pending.current;
    if (!p || retrying) return;
    setRetrying(true);
    try {
      const read = await onSaved();
      // A read that fails again leaves the line as it was; it now says so (review round 42).
      setCommentRetryFailedAgain(!Array.isArray(read));
      if (Array.isArray(read)) foundSaved(p, read);
    } finally {
      setRetrying(false);
    }
  };

  useEffect(() => {
    let live = true;
    fetch("/api/team")
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { members?: Array<{ id: string; full_name?: string | null }> } | null) => {
        if (!live) return;
        if (!d?.members) return setPeopleFailed(true);
        setPeople(d.members.filter((m) => m.id !== viewerId).map((m) => ({ id: m.id, name: m.full_name ?? "Unnamed teammate" })));
      })
      .catch(() => live && setPeopleFailed(true));
    return () => {
      live = false;
    };
  }, [viewerId, peopleTry]);

  const save = async (sendToRep: boolean) => {
    if (!text.trim() || busy || atS === null || held) return;
    const sent = text.trim();
    // Only a box still holding what was saved is cleared: words typed while it saved are the next comment.
    const clearSent = () => setText((t) => (t.trim() === sent ? "" : t));
    const before = new Set((comments ?? []).map((c) => c.id));
    pending.current = null;
    setBusy(true);
    setSaid(null);
    setHeldLineOn(false);
    try {
      const res = await fetch("/api/coach/sales-session/pitch-recordings/comment", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...(pitchId ? { pitchId } : { sessionId }), timestampS: atS, body: sent, sendToRep, visibility, mentions: visibility === "only_me" ? [] : mentions }),
      });
      const d = namingSignedOut(res.status, await res.json().catch(() => null)) as
        | { error?: string; notified?: boolean; mentioned?: number }
        | null;
      // A failure with no sentence (a gateway page, a body cut off) is as unknown as no answer (2026-12-24).
      if (answerMayHaveLanded(res.status, d)) throw new Error("no answer");
      if (!res.ok) {
        setSaid(d?.error ?? "Could not save the comment.");
        return;
      }
      if (!d) {
        // Saved, but what was said about it was cut off: the comment is there, so clear the box and read again.
        setUnsure(null);
        clearSent();
        setMentions([]);
        setSaid(`Saved at ${clock(atS)}.`);
        onSaved();
        return;
      }
      setUnsure(null);
      clearSent();
      setMentions([]);
      const told = d.mentioned ? ` ${d.mentioned} mentioned ${d.mentioned === 1 ? "person was" : "people were"} told.` : "";
      setSaid(
        (visibility === "only_me"
          ? `Saved at ${clock(atS)} as a note only you can see.`
          : sendToRep
            ? d.notified
              ? `Sent to the rep at ${clock(atS)}.`
              : `Saved at ${clock(atS)} and visible to the rep, but the notification did not go out.`
            : `Saved at ${clock(atS)}. Not sent — the rep cannot see it yet.`) + told,
      );
      onSaved();
    } catch {
      // The comment may have been saved (and the rep told): saving again would post it twice. Read the comments again
      // and keep the words, so the person checks first (2026-12-24). The line says whether that read worked.
      const read = await onSaved();
      if (Array.isArray(read) && foundSaved({ sent, before }, read)) return;
      pending.current = { sent, before };
      setUnsure(sent);
      setSaid(null);
      setHeldLineOn(true);
      setCommentRetryFailedAgain(false);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-3 border-t border-subtle pt-3">
      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor="rc-at" className="text-xs text-muted">At</label>
        <input
          id="rc-at"
          value={at}
          onChange={(e) => setAt(e.currentTarget.value)}
          inputMode="numeric"
          className="w-16 rounded-lg border border-subtle bg-base px-2 py-1 text-xs tabular-nums text-primary"
          aria-invalid={atS === null}
        />
        <span className="text-[11px] text-muted">m:ss into the call</span>
      </div>
      <label htmlFor="rc-text" className="sr-only">Comment</label>
      <textarea
        id="rc-text"
        value={text}
        onChange={(e) => setText(e.currentTarget.value)}
        rows={2}
        maxLength={2000}
        placeholder="What should the rep hear here?"
        className="mt-2 w-full rounded-lg border border-subtle bg-base p-2 text-sm text-primary"
      />
      <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
        <label htmlFor="rc-vis" className="text-muted">Who can read it</label>
        <select
          id="rc-vis"
          value={visibility}
          onChange={(e) => setVisibility(e.currentTarget.value as typeof visibility)}
          className="rounded-lg border border-subtle bg-base px-2 py-1 text-xs text-primary"
        >
          <option value="everyone">Everyone who can see this call</option>
          <option value="named">Only the people I mention</option>
          <option value="only_me">Only me</option>
        </select>
      </div>
      {visibility !== "only_me" && peopleFailed && (
        <div className="mt-2">
          <LoadFailedLine onRetry={() => { setPeopleFailed(false); setPeopleTry((n) => n + 1); }} className="text-xs text-muted">
            Couldn&apos;t load your teammates, so no one can be mentioned right now.
          </LoadFailedLine>
        </div>
      )}
      {visibility !== "only_me" && people && people.length > 0 && (
        <fieldset className="mt-2">
          <legend className="mb-1 text-xs text-muted">Mention (they&apos;re notified)</legend>
          <div className="flex flex-wrap gap-1.5">
            {people.map((p) => (
              <button
                key={p.id}
                type="button"
                aria-pressed={mentions.includes(p.id)}
                onClick={() => setMentions((m) => (m.includes(p.id) ? m.filter((x) => x !== p.id) : [...m, p.id]))}
                className={`rounded-full border px-2 py-0.5 text-xs ${mentions.includes(p.id) ? "border-brand bg-brand/10 text-primary" : "border-subtle text-muted hover:text-primary"}`}
              >
                @{p.name}
                {p.id === repId ? " (rep)" : ""}
              </button>
            ))}
          </div>
        </fieldset>
      )}
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={busy || held || !text.trim() || atS === null || visibility === "only_me"}
          title={visibility === "only_me" ? "A note only you can see isn't sent to the rep." : undefined}
          onClick={() => void save(true)}
          className="flex items-center gap-1.5 rounded-lg bg-brand px-3 py-1.5 text-xs font-semibold text-black disabled:opacity-50"
        >
          <Send className="h-3.5 w-3.5" aria-hidden />
          Save and send to rep
        </button>
        <button
          type="button"
          disabled={busy || held || !text.trim() || atS === null}
          onClick={() => void save(false)}
          className="rounded-lg border border-subtle px-3 py-1.5 text-xs text-muted hover:text-primary disabled:opacity-50"
        >
          Save privately
        </button>
      </div>
      {atS === null && <p className="mt-1 text-[11px] text-amber-700 dark:text-amber-300">Write the time as m:ss, for example 1:05.</p>}
      {said && <p role="status" className="mt-2 text-xs text-muted">{said}</p>}
      {heldLineShown && (
        <p role="status" className="mt-2 text-xs text-muted">
          {heldLine}
          {readFailed && (
            <>
              {commentRetryFailedAgain && " It still did not load."}{" "}
              <button type="button" onClick={() => void runRetry()} disabled={retrying} className="underline disabled:opacity-50">
                {retrying ? "Reading…" : "Try again"}
              </button>
            </>
          )}
        </p>
      )}
      {/* Another message can take the line's place while the box is still held: the reason stays on screen whenever the
          Save buttons are off for it (as RecordingsTab's Actions). */}
      {held && !heldLineShown && (
        <p role="status" className="mt-2 text-xs text-muted">
          This comment may have been saved already. Check the comments, then change the words to save it again.
        </p>
      )}
    </div>
  );
}

/**
 * One comment. Its author can edit or remove it (0333): each change is a new revision, never an overwrite, and the
 * comment shows "edited". Removing asks first, since the rep may already have read it.
 */
/**
 * 0467: comments grouped into threads — each first comment with its replies (oldest first). A reply whose first
 * comment was removed (or can't be read) stands on its own, so it is never lost from view. Pure.
 */
export function threads(comments: KeyMoment[]): Array<{ c: KeyMoment; replies: KeyMoment[] }> {
  const ids = new Set(comments.map((c) => c.id));
  const byParent = new Map<string, KeyMoment[]>();
  const top: KeyMoment[] = [];
  for (const c of comments) {
    if (c.parentId && ids.has(c.parentId)) byParent.set(c.parentId, [...(byParent.get(c.parentId) ?? []), c]);
    else top.push(c);
  }
  return top.map((c) => ({ c, replies: byParent.get(c.id) ?? [] }));
}

/** 0467: reply to a thread. The route decides who may (whoever can read the comment); this only sends the words. */
// onSaved reads the thread again. readFailed: whether the latest read failed, so the held line's "could not be read
// again" follows it (cross-exam round 36, D5).
// comments and viewerId: a held reply found in a later read as a new one of mine in this thread is known to be sent.
/** Said when a reply whose answer was lost turns out to be in the thread: news, not a failure, so it is a status (review round 42). */
const REPLY_SENT_LINE = "The server did not answer, but the reply was sent. It is in the replies above.";

function ReplyBox({ commentId, onSaved, readFailed, comments, viewerId }: { commentId: string; onSaved: () => Promise<KeyMoment[] | null> | void; readFailed: boolean; comments: KeyMoment[] | null; viewerId: string | null }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  // A reply whose send got no answer waits until its words change (cross-exam round 32).
  const [unsure, setUnsure] = useState<string | null>(null);
  const held = heldIn(text, unsure) === "whole"; // These boxes never put words back above newer typing, so only the very words sent are held: an added line frees it (supervisor round 33).
  // Whether the no-answer line is the one on screen; worked out from readFailed as it is now (cross-exam round 36, D5).
  const [heldLineOn, setHeldLineOn] = useState(false);
  const shownErr = err ?? (heldLineOn ? (readFailed ? REPLY_NO_ANSWER_UNREAD : REPLY_NO_ANSWER) : null);
  // What the box holds now, read when a send ends (the box stays editable while it sends).
  const textRef = useRef("");
  // The words held and the thread on screen when they were sent: Try again on the held line reads the thread in place,
  // where reloading the page threw away the held words (sweep 2026-12-25).
  const pending = useRef<{ sent: string; before: Set<string> } | null>(null);
  const [retrying, setRetrying] = useState(false);
  const [retryFailedAgain, setRetryFailedAgain] = useState(false);
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="mt-1.5 text-[11px] text-secondary hover:text-primary">
        Reply
      </button>
    );
  }
  // A reply new since the press, by me, in this thread, with these words, means it was sent: the box clears if it still
  // holds them.
  const foundSent = (p: { sent: string; before: Set<string> }, read: KeyMoment[]) => {
    if (!read.some((c) => !p.before.has(c.id) && c.parentId === commentId && !!viewerId && c.authorId === viewerId && (c.detail ?? "").trim() === p.sent)) return false;
    pending.current = null;
    setUnsure((u) => (u === p.sent ? null : u));
    if (textRef.current.trim() === p.sent) {
      setText("");
      textRef.current = "";
    }
    setHeldLineOn(false);
    setErr(REPLY_SENT_LINE);
    return true;
  };
  const runRetry = async () => {
    const p = pending.current;
    if (!p || retrying) return;
    setRetrying(true);
    try {
      const read = await onSaved();
      // A read that fails again leaves the line as it was; it now says so (review round 42).
      setRetryFailedAgain(!Array.isArray(read));
      if (Array.isArray(read)) foundSent(p, read);
    } finally {
      setRetrying(false);
    }
  };
  const send = async () => {
    if (held || busy) return;
    const sent = text.trim();
    const before = new Set((comments ?? []).map((c) => c.id));
    pending.current = null;
    setBusy(true);
    setErr(null);
    setHeldLineOn(false);
    try {
      const r = await fetch("/api/coach/sales-session/pitch-recordings/reply", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ commentId, body: sent }) });
      const j = namingSignedOut(r.status, await r.json().catch(() => null)) as { error?: string } | null;
      if (answerMayHaveLanded(r.status, j)) throw new Error("no answer");
      if (!r.ok) return setErr(j?.error ?? "Couldn't save the reply.");
      setUnsure(null);
      // Words typed while it sent stay in an open box: closing would throw them away.
      if (textRef.current.trim() === sent) {
        setText("");
        textRef.current = "";
        setOpen(false);
      }
      onSaved();
    } catch {
      // The reply may have been saved: sending again would post it twice. Read the thread again, keep the words, and say
      // whether that read worked.
      const read = await onSaved();
      if (Array.isArray(read) && foundSent({ sent, before }, read)) return;
      pending.current = { sent, before };
      setUnsure(sent);
      setErr(null);
      setHeldLineOn(true);
      setRetryFailedAgain(false);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="mt-2 space-y-1.5">
      <textarea value={text} onChange={(e) => { textRef.current = e.currentTarget.value; setText(e.currentTarget.value); }} maxLength={2000} rows={2} aria-label="Reply" placeholder="Write a reply — everyone who can read this comment will see it." className="w-full rounded-lg border border-default bg-surface p-2 text-sm text-primary" />
      <div className="flex gap-2 text-xs">
        <button type="button" disabled={busy || held || !text.trim()} onClick={() => void send()} className="rounded-lg bg-brand px-2.5 py-1 font-semibold text-black disabled:opacity-50">
          {busy ? "Sending…" : "Send reply"}
        </button>
        <button type="button" disabled={busy} onClick={() => { setOpen(false); setText(""); textRef.current = ""; setErr(null); setHeldLineOn(false); }} className="px-1 text-muted hover:text-primary">
          Cancel
        </button>
      </div>
      {shownErr && (
        <p role={shownErr === REPLY_SENT_LINE ? "status" : "alert"} className="text-[11px] text-amber-700 dark:text-amber-300">
          {shownErr}
          {err === null && heldLineOn && readFailed && (
            <>
              {retryFailedAgain && " It still did not load."}{" "}
              <button type="button" onClick={() => void runRetry()} disabled={retrying} className="underline disabled:opacity-50">
                {retrying ? "Reading…" : "Try again"}
              </button>
            </>
          )}
        </p>
      )}
      {/* After Cancel the line above is gone, but the reply may still have been sent: the hold says why (supervisor round 33). */}
      {held && !shownErr && <p role="status" className="text-[11px] text-amber-700 dark:text-amber-300">This reply may have been sent already. Check the replies, then change the words to send it again.</p>}
    </div>
  );
}

function CommentItem({ c, mine, onSeek, onChanged, reply = false, children }: { c: KeyMoment; mine: boolean; onSeek?: (s: number) => void; onChanged: () => void; reply?: boolean; children?: React.ReactNode }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(c.detail ?? "");
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const send = async (payload: { body?: string; remove?: boolean }) => {
    setBusy(true);
    setErr(null);
    try {
      const r = await fetch("/api/coach/sales-session/pitch-recordings/comment", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ commentId: c.id, ...payload }),
      });
      const j = namingSignedOut(r.status, await r.json().catch(() => null)) as { error?: string } | null;
      if (!r.ok) return setErr(j?.error ?? "Couldn't save the change.");
      setEditing(false);
      setConfirmRemove(false);
      onChanged();
    } catch {
      setErr("Couldn't reach the server. Try again.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <li className={reply ? "text-sm" : "rounded-lg border border-subtle bg-base/40 p-3"}>
      <p className="text-[11px] tabular-nums text-muted">
        {reply ? (
          "Reply"
        ) : c.atSeconds !== null ? (
          <button type="button" className="underline-offset-2 hover:underline" onClick={() => onSeek?.(c.atSeconds ?? 0)} disabled={!onSeek}>
            At {clock(c.atSeconds)}
          </button>
        ) : (
          "On this call"
        )}{" "}
        · {momentLabel(c)}
        {c.edited ? " · edited" : ""}
      </p>
      {editing ? (
        <div className="mt-1 space-y-1.5">
          <textarea
            value={text}
            onChange={(e) => setText(e.currentTarget.value)}
            maxLength={2000}
            rows={3}
            aria-label="Edit comment"
            className="w-full rounded-lg border border-default bg-surface p-2 text-sm text-primary"
          />
          <div className="flex gap-2 text-xs">
            <button type="button" disabled={busy || !text.trim()} onClick={() => void send({ body: text })} className="rounded-lg bg-brand px-2.5 py-1 font-semibold text-black disabled:opacity-50">
              Save
            </button>
            <button type="button" disabled={busy} onClick={() => { setEditing(false); setText(c.detail ?? ""); }} className="px-1 text-muted hover:text-primary">
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <p className="mt-1 text-sm text-primary">
          {/* Phase 15d (F9.8): a #tag links to the calls whose comments carry it. */}
          {splitTags(c.detail ?? "").map((p, i) =>
            p.tag ? (
              <Link key={i} href={`/dashboard/remote-sales/search?tag=${encodeURIComponent(p.tag)}`} className="text-brand hover:underline">
                {p.text}
              </Link>
            ) : (
              <span key={i}>{p.text}</span>
            ),
          )}
        </p>
      )}
      {mine && !editing && (
        <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px]">
          <button type="button" disabled={busy} onClick={() => setEditing(true)} className="text-secondary hover:text-primary">
            Edit
          </button>
          {confirmRemove ? (
            <>
              <span className="text-secondary">Remove it? The rep may already have read it.</span>
              <button type="button" disabled={busy} onClick={() => void send({ remove: true })} className="font-semibold text-primary hover:underline">
                Remove
              </button>
              <button type="button" disabled={busy} onClick={() => setConfirmRemove(false)} className="text-muted hover:text-primary">
                Keep it
              </button>
            </>
          ) : (
            <button type="button" disabled={busy} onClick={() => setConfirmRemove(true)} className="text-secondary hover:text-primary">
              Remove
            </button>
          )}
        </div>
      )}
      {err && <p role="status" className="mt-1 text-[11px] text-amber-700 dark:text-amber-300">{err}</p>}
      {children}
    </li>
  );
}
