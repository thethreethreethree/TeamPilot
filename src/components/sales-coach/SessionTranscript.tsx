"use client";

import { SpeakerNamesForm } from "@/components/sales-coach/SpeakerNamesForm";
import type { SpeakerNames } from "@/lib/coach/remote/speakerNames";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { notesPredateCorrections } from "@/lib/coach/transcriptEdits";
import { ChevronDown, Loader2, FileText, MessageSquarePlus, Pencil, Search } from "lucide-react";
import { isCompanyAdminRole, useCurrentUserRole, useIsSalesCoachManager } from "@/lib/hooks/useCurrentUserRole";
import { CALL_COMMENTS_CHANGED } from "@/lib/coach/remote/callCommentsEvent";
import { errorText } from "@/lib/http/errorText";
import { sendJson } from "@/lib/http/fetchJson";
import { madeSincePress } from "@/lib/http/madeSincePress";
import { BUSY_RUN_LINE, BUSY_RUN_NONE, BUSY_RUN_UNREAD, busyRunSentence, lostRunEndsAt, lostVerdict, markLost, startLostRun, stoppedRunLine, type LostRead, type LostRun } from "@/lib/http/lostAnswer";
import { keepRun, readHold, runOfHold } from "@/lib/http/heldRunStore";
import { RUN_CLAIMS } from "@/lib/http/webRunWindows";
import { COMMENT_ROUTE_MAX_S } from "@/lib/coach/remote/commentRouteWindow";
import StillRunningLine from "@/components/ui/StillRunningLine";
import { TRANSCRIPT_EDIT_MAX_S } from "@/lib/coach/remote/transcriptEditBudget";
import LoadFailedLine from "@/components/ui/LoadFailedLine";


/**
 * SessionTranscript — a collapsible full-transcript view for a session (partner meeting 9/2, John Ramos: admin
 * access to full session transcripts for testing/feedback). Lazily fetches the segments on expand from
 * GET /segments, which is RLS-gated to the session's OWNER or a same-company admin/manager (0084) — so the rep
 * sees their own, an admin sees any of the team's, and a peer sees an honest empty. Speaker-labeled turns.
 *
 * RSS Phase 2 (Gong F9.4): a search box pinned at the top highlights matching lines, and — when the page has a
 * player and passes `onSeek` with the session's start time — tapping a line plays from it. Both are optional,
 * so every existing use renders exactly as before.
 *
 * Editable transcripts (2026-11-23, migration 0311): the call's rep and their managers can correct a line (pencil on
 * the line). A correction is a new transcript version — the original words stay, and an "edited" mark shows them.
 */

/** Whether a notes refresh takes a run claim (RUN_CLAIMS, review round 49): a 504 there is held until the claim goes stale. */
const REFRESH_CLAIMED = RUN_CLAIMS["PUT coach/sales-session/[id]/transcript-edit"].claimed;
/**
 * A notes refresh the platform stopped (504/408), or one held behind another press's refresh (409 `building`), is kept in
 * this tab (review round 50), per call and per set of corrections, as the route's run claim is (notesRefreshRunKey: the
 * call and its correction count; a new correction is a new key). The newest correction's time stands for the set here,
 * since a new correction always moves it. A reload inside the hold keeps Refresh off and says the same line.
 */
export const REFRESH_HOLD_SCOPE = "notes-refresh";
export const refreshHoldKey = (sessionId: string, latestEditAt: string | null) => `${sessionId}:${latestEditAt ?? ""}`;

type Seg = { speaker: "agent" | "customer" | "unknown"; text: string; seq: number; spoken_at: string | null };
type Mark = { seq: number; original: string; editedAt: string; editedByName: string | null; count: number };

export function SessionTranscript({
  sessionId,
  startedAt,
  onSeek,
  speakerNames = false,
  featureRequests = false,
  lineComments = false,
}: {
  sessionId: string;
  /**
   * Action Mode edits (2026-12-15, "Manager Section Idea"): a manager reading the transcript leaves feedback or a lesson
   * on a line, as a call comment at that second (the same comments the rep reads on the Coaching tab).
   */
  lineComments?: boolean;
  /** C-CI-81 (0488): phone/video sales calls — flag a customer's line as a feature request. */
  featureRequests?: boolean;
  /** Phone/video calls (0343, F8.5): show the speakers' given names and let the rep or a manager set them. */
  speakerNames?: boolean;
  /** The session's start, to turn a line's spoken_at into seconds into the recording. */
  startedAt?: string | null;
  /** Plays the recording from a second. Omitted where there is no player. */
  onSeek?: (seconds: number) => void;
}) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [segs, setSegs] = useState<Seg[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);

  const [canEdit, setCanEdit] = useState(false);
  const [names, setNames] = useState<SpeakerNames>({});
  const [marks, setMarks] = useState<Map<number, Mark>>(new Map());
  const [notesBuiltAt, setNotesBuiltAt] = useState<string | null>(null);
  const [latestEditAt, setLatestEditAt] = useState<string | null>(null); // any edit, incl. a speaker change (0328)
  const [aiNotes, setAiNotes] = useState(true); // false for a meeting or huddle: no AI notes to refresh
  const [editing, setEditing] = useState<number | null>(null);
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [showOriginal, setShowOriginal] = useState<number | null>(null);
  const scManager = useIsSalesCoachManager();
  const role = useCurrentUserRole();
  const canComment = lineComments && (scManager || isCompanyAdminRole(role));
  // The line a manager is commenting on, their words, and the result.
  const [commenting, setCommenting] = useState<number | null>(null);
  // Each line keeps its own words: opening Comment on another line, or Cancel and Comment again, used to empty the box
  // and lose a comment being typed, held words included (supervisor round 36).
  const [drafts, setDrafts] = useState<Record<number, string>>({});
  const draftOf = (seq: number) => drafts[seq] ?? "";
  const comment = commenting === null ? "" : draftOf(commenting);
  const setComment = (seq: number, v: string) => setDrafts((d) => ({ ...d, [seq]: v }));
  // What the boxes hold now, read after the save: a line closes only while it still holds what was sent (supervisor
  // round 33).
  const draftsRef = useRef<Record<number, string>>({});
  useEffect(() => { draftsRef.current = drafts; }, [drafts]);
  const [commentBusy, setCommentBusy] = useState(false);
  // A line comment whose save got no answer (supervisor round 31). The call's comments are read here: a comment of mine
  // with these words made since the press is this one, so the line closes and says so; "absent" (the read worked and
  // shows none) offers Send again anyway; "unclear" (one whose time cannot be read) says it may be an earlier one and
  // offers the same; "failed" keeps Send off until Try again reads them (sweep 2026-12-25: the only way out was to
  // change the words, and the manager may want the same words). `still`: a Try again whose read failed again.
  // "running" (sweep 2026-12-26, as RemoteCallComments): a read straight after a lost answer can come before the insert
  // still in flight, so "not there" before endsAt (the route's time plus the margin, from the press) keeps Send off
  // behind a read-only Check again, and the comments are read again by themselves once that time is up.
  type CommentHold = { seq: number; text: string; pressedAt: number; endsAt: number; read: "absent" | "unclear" | "failed" | "running"; still: boolean };
  const [commentUnsure, setCommentUnsure] = useState<CommentHold | null>(null);
  const commentHeld = (seq: number) => commentUnsure !== null && commentUnsure.seq === seq && draftOf(seq).trim() === commentUnsure.text;
  const commentShut = (seq: number) => commentHeld(seq) && (commentUnsure?.read === "failed" || commentUnsure?.read === "running");
  const commentTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (commentTimer.current) clearTimeout(commentTimer.current); }, []);
  const [commented, setCommented] = useState<{ seq: number; ok: boolean; text: string } | null>(null);
  const [commentRetrying, setCommentRetrying] = useState(false);
  // The call's comments as this viewer reads them, or null when the read failed.
  const readCallComments = async (): Promise<{ moments: Array<{ kind?: string; parentId?: string; authorId?: string; detail?: string | null; createdAt?: string }>; viewerId: string | null } | null> => {
    try {
      const r = await fetch(`/api/coach/sales-session/pitch-recordings/comment?sessionId=${encodeURIComponent(sessionId)}`, { cache: "no-store" });
      if (!r.ok) return null;
      const j = (await r.json()) as { moments?: unknown; viewerId?: string };
      return Array.isArray(j.moments) ? { moments: j.moments, viewerId: j.viewerId ?? null } : null;
    } catch {
      return null;
    }
  };
  const settleComment = (h: Omit<CommentHold, "read" | "still">, read: NonNullable<Awaited<ReturnType<typeof readCallComments>>>) => {
    if (commentTimer.current) { clearTimeout(commentTimer.current); commentTimer.current = null; }
    const same = read.moments.filter((m) => m.kind === "comment" && !m.parentId && !!read.viewerId && m.authorId === read.viewerId && (m.detail ?? "").trim() === h.text);
    const since = same.map((m) => madeSincePress(m.createdAt, h.pressedAt));
    if (since.includes(true)) {
      setCommentUnsure(null);
      if ((draftsRef.current[h.seq] ?? "").trim() === h.text) {
        setCommenting((c) => (c === h.seq ? null : c));
        setComment(h.seq, "");
      }
      return setCommented({ seq: h.seq, ok: true, text: "The server did not answer, but the comment was saved. It is in the call's comments." });
    }
    if (!since.includes(null) && Date.now() < h.endsAt) {
      setCommentUnsure({ ...h, read: "running", still: false });
      commentTimer.current = setTimeout(() => void readAndSettle(h), h.endsAt - Date.now() + 250);
      return;
    }
    setCommentUnsure({ ...h, read: since.includes(null) ? "unclear" : "absent", still: false });
  };
  // A read of the comments for a held comment; one that fails says so and keeps Send off.
  const readAndSettle = async (h: Omit<CommentHold, "read" | "still">) => {
    const read = await readCallComments();
    if (!read) return setCommentUnsure({ ...h, read: "failed", still: false });
    settleComment(h, read);
  };
  const recheckComment = async () => {
    const h = commentUnsure;
    if (!h || commentRetrying) return;
    setCommentRetrying(true);
    try {
      const read = await readCallComments();
      // "It still did not load" only after a Try again on a read that had already failed.
      if (!read) return setCommentUnsure({ ...h, read: "failed", still: h.read === "failed" });
      settleComment(h, read);
    } finally {
      setCommentRetrying(false);
    }
  };
  const commentHeldLine = (h: CommentHold) =>
    h.read === "absent"
      ? "The server did not answer, and the call's comments read again do not show this comment, so it probably was not saved. Press Send to the rep again anyway to send it."
      : h.read === "unclear"
        ? "The server did not answer. The call's comments show a comment of yours with these words, but it may be an earlier one: check them, and press Send to the rep again anyway only if it is not this one."
        : "The server did not answer, so the comment may have been saved, and the call's comments could not be read again. Send waits until Try again reads them, so the rep is not told twice." +
          (h.still ? " It still did not load." : "");
  const sendComment = async (seq: number, atS: number) => {
    if (!draftOf(seq).trim() || commentBusy || commentShut(seq)) return;
    const sent = draftOf(seq).trim();
    const pressedAt = Date.now();
    const endsAt = lostRunEndsAt(startLostRun(COMMENT_ROUTE_MAX_S, pressedAt));
    setCommentBusy(true);
    setCommented(null);
    try {
      const r = await sendJson("/api/coach/sales-session/pitch-recordings/comment", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId, timestampS: Math.floor(atS), body: sent, sendToRep: true, visibility: "everyone", mentions: [] }),
      });
      const j = (r.j ?? {}) as { error?: string; notified?: boolean };
      // No answer: the comment may be saved and the rep told, so sending again posted it twice (supervisor round 28).
      // The call's comments are read here to settle it, and the comments panel is asked to read again too.
      if (r.unknown) {
        window.dispatchEvent(new Event(CALL_COMMENTS_CHANGED));
        const read = await readCallComments();
        if (!read) return setCommentUnsure({ seq, text: sent, pressedAt, endsAt, read: "failed", still: false });
        return settleComment({ seq, text: sent, pressedAt, endsAt }, read);
      }
      if (!r.ok) {
        setCommented({ seq, ok: false, text: j.error ?? "Couldn't save the comment." });
        return;
      }
      // An answer cut off on the way back still saved it; whether the rep was told is then unknown, so say neither way.
      const told = typeof j.notified === "boolean" ? j.notified : null;
      setCommented({
        seq,
        ok: true,
        text: told === true ? "Sent to the rep. It's in the call's comments." : told === false ? "Saved and visible to the rep, but the notification didn't go out." : "Saved. It's in the call's comments.",
      });
      setCommentUnsure(null);
      if ((draftsRef.current[seq] ?? "").trim() === sent) {
        setCommenting((c) => (c === seq ? null : c));
        setComment(seq, "");
      }
      window.dispatchEvent(new Event(CALL_COMMENTS_CHANGED));
    } catch {
      setCommented({ seq, ok: false, text: "Couldn't reach the server." });
    } finally {
      setCommentBusy(false);
    }
  };
  // C-CI-81: the line being flagged as a feature request, its words, and the result.
  const [asking, setAsking] = useState<number | null>(null);
  const [ask, setAsk] = useState("");
  const [askBusy, setAskBusy] = useState(false);
  const [asked, setAsked] = useState<{ seq: number; ok: boolean; text: string } | null>(null);
  const fileRequest = async (seq: number, atMs: number | null) => {
    setAskBusy(true);
    try {
      const r = await sendJson(`/api/coach/remote/${sessionId}/feature-requests`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ seq, atMs, title: ask.trim() }) });
      const j = (r.j ?? {}) as { error?: string };
      // No answer: the request may be filed (the list is append-only), so saving again filed it twice.
      if (r.unknown) {
        setAsked({ seq, ok: false, text: "The server did not answer, so the request may have been saved. Check the Market page before saving it again." });
        return;
      }
      setAsked(r.ok ? { seq, ok: true, text: "Saved as a feature request — it's listed on the Market page." } : { seq, ok: false, text: j.error ?? "Couldn't save it." });
      if (r.ok) {
        setAsking(null);
        setAsk("");
      }
    } catch {
      setAsked({ seq, ok: false, text: "Couldn't reach the server." });
    } finally {
      setAskBusy(false);
    }
  };
  // Corrections redo the free reads at once; the AI notes only when asked (several paid calls) — 2026-11-23.
  const [refreshing, setRefreshing] = useState<"idle" | "sending" | "sent">("idle");
  // A refresh with no answer: the notes' build time before the press, and what the last check of them found, judged
  // against the clock (review round 43). "running": read, not rewritten, but the route's time is not up, so the refresh
  // may still be going and only a read-only Check again is offered; "none": read, not rewritten, and the time is up, so
  // "Refresh again anyway" is offered; "failed": the read failed. It used to offer "Refresh again anyway" a few seconds
  // after the press, while the first refresh (about a minute, several paid AI calls, no guard against a second) ran.
  // `busy`: the route's sentence when the refresh was answered 409 `building` (fixer 34 follow-up, review round 50).
  // `stoppedAt`: when a refresh the platform stopped is let go of by the server, for its line (review round 50).
  const [refreshUnsure, setRefreshUnsure] = useState<{ builtAt: string | null; read: "running" | "none" | "failed"; busy?: string; stoppedAt?: number } | null>(null);
  const refreshRun = useRef<LostRun | null>(null);
  // The kept hold's key for the refresh pressed (or restored), so its check keeps or clears the same one.
  const refreshKey = useRef("");
  const refreshSending = useRef(false);
  const readNotes = async (builtAt: string | null): Promise<{ read: LostRead; now: string | null }> => {
    try {
      const res = await fetch(`/api/coach/sales-session/${sessionId}/transcript-edit`, { cache: "no-store" });
      if (!res.ok) return { read: "failed", now: null };
      const now = ((await res.json()) as { notesBuiltAt?: string | null }).notesBuiltAt ?? null;
      return { read: now && (!builtAt || Date.parse(now) > Date.parse(builtAt)) ? "new" : "none", now };
    } catch {
      return { read: "failed", now: null };
    }
  };
  const checkNotes = async (builtAt: string | null, busy?: string): Promise<void> => {
    const { read, now } = await readNotes(builtAt);
    const v = lostVerdict(read, refreshRun.current);
    const run = refreshRun.current;
    const stopped = (v === "running" || v === "failed") && run?.timedOut === true ? run : null;
    const held = (v === "running" || v === "failed") && (stopped !== null || !!busy) ? run : null;
    // unsaved-result: none (the refreshed AI notes are saved on the call; this panel shows no unsaved AI answer)
    if (refreshKey.current) keepRun(REFRESH_HOLD_SCOPE, refreshKey.current, held, !!busy && !stopped);
    if (v === "new") {
      refreshRun.current = null;
      setNotesBuiltAt(now);
      setRefreshUnsure(null);
      setNote("The AI notes were rewritten from the corrected transcript. They show the next time this call is opened.");
      return;
    }
    setRefreshUnsure({ builtAt, read: v, ...(busy ? { busy } : {}), ...(stopped ? { stoppedAt: lostRunEndsAt(stopped) } : {}) });
  };
  const refreshNotes = async () => {
    if (refreshSending.current) return;
    refreshSending.current = true;
    setRefreshing("sending");
    setNote(null);
    const builtAt = notesBuiltAt;
    refreshKey.current = refreshHoldKey(sessionId, latestEditAt);
    const run = startLostRun(TRANSCRIPT_EDIT_MAX_S);
    const r = await sendJson(`/api/coach/sales-session/${sessionId}/transcript-edit`, { method: "PUT" });
    refreshSending.current = false;
    // No answer: the refresh may be running already, and each one is several paid AI calls with no guard against a
    // second, so a plain "Try again" could pay twice (round 28 sweep). The notes are read at once; until the route's time
    // is up a read that shows nothing new only offers Check again (review round 43). The route answers before the AI runs
    // (it works after the response), so a 2xx cut off does not mean the refresh has stopped; only a 504 or 408 does.
    if (r.unknown) {
      // A refresh holds a run claim until its run settles, so a 504 is held until that claim goes stale (review round 49).
      refreshRun.current = markLost(run, r.status && (r.status < 200 || r.status >= 300) ? r.status : null, REFRESH_CLAIMED);
      setRefreshUnsure({ builtAt, read: "running" });
      setRefreshing("sent");
      await checkNotes(builtAt);
      return;
    }
    // Another press's refresh holds the route's claim: nothing was paid for, and that refresh rewrites the notes. Read
    // them, and hold Refresh until that refresh could have finished (fixer 34 follow-up, review round 50).
    const busyLine = busyRunSentence(r.status, r.j);
    if (busyLine) {
      refreshRun.current = run;
      setRefreshUnsure({ builtAt, read: "running", busy: busyLine });
      setRefreshing("sent");
      await checkNotes(builtAt, busyLine);
      return;
    }
    refreshRun.current = null;
    setRefreshUnsure(null);
    if (!r.ok) {
      setNote((r.j as { error?: string } | null)?.error ?? "Couldn't refresh the notes. Try again.");
      setRefreshing("idle");
      return;
    }
    setNote("Refreshing the summary, review and follow-through from the corrected transcript. They take about a minute and show the next time this call is opened.");
    setRefreshing("sent");
  };

  const load = useCallback(async () => {
    setLoading(true);
    setError(false);
    try {
      const [res, ed] = await Promise.all([
        fetch(`/api/coach/sales-session/${sessionId}/segments`),
        // The corrections are an extra layer: if they can't load, the transcript still shows, without edit controls.
        fetch(`/api/coach/sales-session/${sessionId}/transcript-edit`).catch(() => null),
      ]);
      // Names are an extra layer too: if they can't load, the plain labels show.
      if (speakerNames) {
        const nr = await fetch(`/api/coach/remote/${encodeURIComponent(sessionId)}/speaker-names`).catch(() => null);
        const nj = nr && nr.ok ? ((await nr.json().catch(() => null)) as { names?: SpeakerNames } | null) : null;
        setNames(nj?.names ?? {});
      }
      if (res.ok) setSegs(((await res.json()).segments ?? []) as Seg[]);
      else setError(true);
      const e = ed && ed.ok ? ((await ed.json()) as { canEdit?: boolean; edits?: Mark[]; notesBuiltAt?: string | null; aiNotes?: boolean }) : null;
      setNotesBuiltAt(e?.notesBuiltAt ?? null);
      setLatestEditAt((e as { latestEditAt?: string } | null)?.latestEditAt ?? null);
      setAiNotes(e?.aiNotes !== false);
      setCanEdit(!!e?.canEdit);
      setMarks(new Map((e?.edits ?? []).map((m) => [m.seq, m])));
      // A stopped or busy refresh held before a reload (review round 50): held again for the same corrections, with the
      // same line, unless the notes were rebuilt after its press.
      const key = refreshHoldKey(sessionId, (e as { latestEditAt?: string } | null)?.latestEditAt ?? null);
      const kept = e && !refreshRun.current ? readHold(REFRESH_HOLD_SCOPE, key) : null;
      if (kept && (kept.stopped || kept.busy)) {
        const builtAfter = !!e?.notesBuiltAt && Date.parse(e.notesBuiltAt) > (kept.pressedAt ?? kept.endsAt);
        if (builtAfter) keepRun(REFRESH_HOLD_SCOPE, key, null);
        else {
          refreshKey.current = key;
          refreshRun.current = runOfHold(kept);
          setRefreshUnsure({ builtAt: e?.notesBuiltAt ?? null, read: "running", ...(kept.stopped ? { stoppedAt: kept.endsAt } : { busy: BUSY_RUN_LINE }) });
          setRefreshing("sent");
        }
      }
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }, [sessionId, speakerNames]);

  const save = async (seq: number) => {
    setSaving(true);
    setNote(null);
    try {
      const r = await fetch(`/api/coach/sales-session/${sessionId}/transcript-edit`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ seq, text: draft }),
      });
      const j = (await r.json().catch(() => ({}))) as { error?: string; changed?: boolean };
      if (!r.ok) throw new Error(j.error ?? "Couldn't save the correction.");
      setEditing(null);
      if (j.changed) {
        setNote("Saved. Keyword hits and talk stats now use the corrected words. The AI notes were written from the earlier words — refresh them below if this changes their meaning.");
        await load();
      }
    } catch (err) {
      setNote(errorText(err, "Couldn't save the correction."));
    } finally {
      setSaving(false);
    }
  };

  // Who said the line (0328): the other speaker, as a new version like a word correction.
  const saveSpeaker = async (seq: number, speaker: "agent" | "customer") => {
    setSaving(true);
    setNote(null);
    try {
      const r = await fetch(`/api/coach/sales-session/${sessionId}/transcript-edit`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ seq, speaker }),
      });
      const j = (await r.json().catch(() => ({}))) as { error?: string; changed?: boolean };
      if (!r.ok) throw new Error(j.error ?? "Couldn't save the change.");
      setEditing(null);
      setNote(`Saved: that line is now the ${speaker === "agent" ? "rep's" : "customer's"}. Talk stats and keyword hits follow it.`);
      await load();
    } catch (err) {
      setNote(errorText(err, "Couldn't save the change."));
    } finally {
      setSaving(false);
    }
  };

  // Whole words, case-insensitive, punctuation ignored — the same rule as keyword trackers.
  const matches = useMemo(() => {
    const q = query.toLowerCase().split(/[^\p{L}\p{N}']+/u).filter(Boolean).join(" ");
    if (!q || !segs) return new Set<number>();
    const norm = (t: string) => " " + t.toLowerCase().split(/[^\p{L}\p{N}']+/u).filter(Boolean).join(" ") + " ";
    return new Set(segs.filter((s) => norm(s.text).includes(" " + q + " ")).map((s) => s.seq));
  }, [query, segs]);
  const base = startedAt ? Date.parse(startedAt) : NaN;
  const secondsOf = (s: Seg): number | null => {
    const t = s.spoken_at ? Date.parse(s.spoken_at) : NaN;
    return Number.isFinite(t) && Number.isFinite(base) && t >= base ? (t - base) / 1000 : null;
  };

  const toggle = () => {
    const next = !open;
    setOpen(next);
    if (next && segs === null && !loading) void load();
  };

  return (
    <section className="rounded-xl border border-default bg-surface">
      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        className="flex w-full items-center gap-2 px-4 py-3 text-sm font-semibold text-primary"
      >
        <FileText size={16} className="text-muted" />
        Full transcript
        <ChevronDown size={16} className={`ml-auto text-muted transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div className="border-t border-default px-4 py-3">
          {/* Only the first read swaps the transcript for a spinner. The re-read after a correction keeps the lines (and the
              reader's place) on screen; if it fails, they stay and a line says they may be out of date. */}
          {loading && segs === null ? (
            <div className="flex items-center gap-2 py-6 text-sm text-muted">
              <Loader2 size={14} className="animate-spin" /> Loading the transcript…
            </div>
          ) : error && segs === null ? (
            <LoadFailedLine onRetry={() => load()} className="py-4 text-sm text-amber-600 dark:text-amber-400">Couldn&apos;t load the transcript.</LoadFailedLine>
          ) : segs && segs.length === 0 ? (
            <p className="py-4 text-sm text-muted">No transcript captured for this session.</p>
          ) : (
            <div className="flex flex-col gap-2.5">
              {error && !loading && <LoadFailedLine onRetry={() => load()} className="text-xs text-amber-700 dark:text-amber-300">The last refresh did not finish. What is shown is from the last load and may be out of date.</LoadFailedLine>}
              <label className="sticky top-0 z-10 flex items-center gap-1.5 rounded-lg border border-default bg-base px-2 py-1">
                <Search size={14} className="text-muted" aria-hidden />
                <span className="sr-only">Search the transcript</span>
                <input
                  value={query}
                  onChange={(e) => setQuery(e.currentTarget.value)}
                  placeholder="Search this call"
                  className="w-full bg-transparent text-sm text-primary outline-none"
                />
                {query.trim() && (
                  <span className="shrink-0 text-xs text-muted" aria-live="polite">
                    {matches.size} {matches.size === 1 ? "line" : "lines"}
                  </span>
                )}
              </label>
              {speakerNames && canEdit && <SpeakerNamesForm sessionId={sessionId} names={names} onSaved={setNames} />}
              {note && (
                <p role="status" className="rounded-lg border border-default bg-base px-2 py-1.5 text-xs text-secondary">
                  {note}
                </p>
              )}
              {refreshUnsure && (refreshUnsure.read === "failed" ? (
                <LoadFailedLine onRetry={() => checkNotes(refreshUnsure.builtAt, refreshUnsure.busy)} className="text-xs text-amber-700 dark:text-amber-300">
                  {refreshUnsure.busy ? BUSY_RUN_UNREAD : "The server did not answer, so the notes may be refreshing already, and they could not be read to check. Each refresh is several paid AI calls, so asking again could pay twice."}
                </LoadFailedLine>
              ) : refreshUnsure.read === "running" ? (
                <StillRunningLine onCheck={() => checkNotes(refreshUnsure.builtAt, refreshUnsure.busy)} className="text-xs text-amber-700 dark:text-amber-300">
                  {refreshUnsure.stoppedAt
                    ? stoppedRunLine("The notes refresh", "Refresh the AI notes stays off", refreshUnsure.stoppedAt)
                    : (refreshUnsure.busy ?? "The server did not answer, so the notes may be refreshing already. A refresh takes about a minute and is several paid AI calls, so asking again waits until it has had time to finish: use Check again to read whether they were rewritten.")}
                </StillRunningLine>
              ) : (
                <div role="alert" className="flex flex-wrap items-center gap-2 text-xs text-amber-700 dark:text-amber-300">
                  <span>{refreshUnsure.busy ? BUSY_RUN_NONE : "The server did not answer, and the notes read again have not been rewritten after the time a refresh takes, so it probably did not run. Press Refresh again anyway to ask once more."}</span>
                  <button type="button" onClick={() => void refreshNotes()} className="rounded-lg border border-default px-2 py-0.5 text-primary hover:bg-base">
                    Refresh again anyway
                  </button>
                </div>
              ))}
              {canEdit && aiNotes && refreshing !== "sent" && notesPredateCorrections([...[...marks.values()].map((m) => m.editedAt), ...(latestEditAt ? [latestEditAt] : [])], notesBuiltAt) && (
                <span className="text-[11px] text-secondary">The AI notes (summary, review, follow-through) were made before your latest correction.</span>
              )}
              {canEdit && aiNotes && refreshing !== "sent" && notesPredateCorrections([...[...marks.values()].map((m) => m.editedAt), ...(latestEditAt ? [latestEditAt] : [])], notesBuiltAt) && (
                <button
                  type="button"
                  disabled={refreshing === "sending"}
                  onClick={() => void refreshNotes()}
                  className="self-start rounded-lg border border-default px-2.5 py-1 text-xs text-primary hover:bg-base disabled:opacity-50"
                >
                  {refreshing === "sending" ? "Asking…" : "Refresh the AI notes with these corrections"}
                </button>
              )}
              {segs?.map((s) => (
                <p
                  key={s.seq}
                  className={`text-sm leading-relaxed ${matches.has(s.seq) ? "rounded bg-ember-400/15 px-1" : ""}`}
                >
                  {onSeek && secondsOf(s) !== null && (
                    <button
                      type="button"
                      onClick={() => onSeek(secondsOf(s)!)}
                      aria-label={`Play from ${Math.floor(secondsOf(s)! / 60)}:${String(Math.floor(secondsOf(s)! % 60)).padStart(2, "0")}`}
                      className="mr-2 text-xs tabular-nums text-muted hover:text-primary"
                    >
                      {Math.floor(secondsOf(s)! / 60)}:{String(Math.floor(secondsOf(s)! % 60)).padStart(2, "0")}
                    </button>
                  )}
                  <span
                    className={`mr-2 text-xs font-bold uppercase tracking-wide ${
                      s.speaker === "agent" ? "text-emerald-600 dark:text-emerald-400" : s.speaker === "customer" ? "text-sky-600 dark:text-sky-400" : "text-muted"
                    }`}
                  >
                    {s.speaker === "agent" ? (names.rep ?? "Rep") : s.speaker === "customer" ? (names.customer ?? "Customer") : "?"}
                  </span>
                  {editing === s.seq ? (
                    <span className="mt-1 block space-y-1">
                      <textarea
                        autoFocus
                        value={draft}
                        onChange={(e) => setDraft(e.currentTarget.value)}
                        maxLength={4000}
                        rows={Math.min(6, Math.max(2, Math.ceil(draft.length / 80)))}
                        aria-label="Corrected words for this line"
                        className="w-full rounded-lg border border-default bg-base px-2 py-1 text-sm text-primary"
                      />
                      <span className="flex items-center gap-2">
                        <button type="button" disabled={saving || !draft.trim()} onClick={() => void save(s.seq)} className="rounded-lg bg-ember-400 px-2.5 py-1 text-xs font-semibold text-ink-950 disabled:opacity-50">
                          {saving ? "Saving…" : "Save correction"}
                        </button>
                        <button type="button" disabled={saving} onClick={() => setEditing(null)} className="text-xs text-muted hover:text-primary">
                          Cancel
                        </button>
                        {(s.speaker === "agent" || s.speaker === "customer") && (
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => void saveSpeaker(s.seq, s.speaker === "agent" ? "customer" : "agent")}
                            className="text-xs text-secondary underline-offset-2 hover:text-primary hover:underline"
                          >
                            Said by the {s.speaker === "agent" ? "customer" : "rep"}
                          </button>
                        )}
                        <span className="text-[11px] text-muted">The original stays on record.</span>
                      </span>
                    </span>
                  ) : (
                    <>
                      <span className="text-secondary">{s.text}</span>
                      {marks.has(s.seq) && (
                        <button
                          type="button"
                          onClick={() => setShowOriginal(showOriginal === s.seq ? null : s.seq)}
                          aria-expanded={showOriginal === s.seq}
                          className="ml-1.5 text-[11px] italic text-muted underline decoration-dotted hover:text-primary"
                        >
                          edited
                        </button>
                      )}
                      {canEdit && (
                        <button
                          type="button"
                          onClick={() => {
                            setEditing(s.seq);
                            setDraft(s.text);
                            setNote(null);
                          }}
                          aria-label="Correct this line"
                          className="ml-1.5 inline-flex align-middle text-muted opacity-60 hover:text-primary hover:opacity-100"
                        >
                          <Pencil size={12} aria-hidden />
                        </button>
                      )}
                      {/* Action Mode edits (2026-12-15): the light bulb is gone ("too incognito"). A manager gets an
                          obvious Comment button on every line; the feature-request flag (C-CI-81) is kept, inside the
                          manager's comment box and, for a rep, as a labeled button. */}
                      {canComment && secondsOf(s) !== null && commenting !== s.seq && (
                        <button
                          type="button"
                          onClick={() => { setCommenting(s.seq); setCommented(null); setAsking(null); }}
                          aria-label={`Comment on this line for the rep`}
                          className="ml-2 inline-flex items-center gap-1 rounded-full border border-emerald-500/50 bg-emerald-500/10 px-2 py-0.5 align-middle text-[11px] font-semibold text-emerald-700 hover:bg-emerald-500/20 dark:text-emerald-300"
                        >
                          <MessageSquarePlus size={12} aria-hidden /> Comment
                        </button>
                      )}
                      {!canComment && featureRequests && s.speaker === "customer" && asking !== s.seq && (
                        <button
                          type="button"
                          onClick={() => { setAsking(s.seq); setAsk(""); setAsked(null); }}
                          aria-label="Flag this line as a feature request"
                          className="ml-2 align-middle text-[11px] text-secondary underline-offset-2 hover:text-primary hover:underline"
                        >
                          Feature request
                        </button>
                      )}
                      {commenting === s.seq && (
                        <span className="mt-1.5 block space-y-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/5 p-2">
                          <span className="block text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                            Feedback or a lesson for the rep at {Math.floor(secondsOf(s)! / 60)}:{String(Math.floor(secondsOf(s)! % 60)).padStart(2, "0")}
                          </span>
                          <textarea
                            autoFocus
                            value={comment}
                            maxLength={2000}
                            rows={2}
                            onChange={(e) => setComment(s.seq, e.currentTarget.value)}
                            placeholder="What should the rep hear here?"
                            aria-label="Comment for the rep"
                            className="w-full rounded-lg border border-default bg-base px-2 py-1 text-sm text-primary"
                          />
                          <span className="flex flex-wrap items-center gap-2">
                            <button type="button" disabled={commentBusy || commentShut(s.seq) || !comment.trim()} onClick={() => void sendComment(s.seq, secondsOf(s)!)} className="rounded-lg bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white disabled:opacity-50">
                              {commentBusy ? "Sending…" : commentHeld(s.seq) && !commentShut(s.seq) ? "Send to the rep again anyway" : "Send to the rep"}
                            </button>
                            <button type="button" disabled={commentBusy} onClick={() => setCommenting(null)} className="text-xs text-muted hover:text-primary">Cancel</button>
                            {featureRequests && s.speaker === "customer" && (
                              <button type="button" disabled={commentBusy} onClick={() => { setCommenting(null); setAsking(s.seq); setAsk(""); setAsked(null); }} className="ml-auto text-[11px] text-secondary underline-offset-2 hover:text-primary hover:underline">
                                Flag as a feature request instead
                              </button>
                            )}
                          </span>
                          {/* The reason stays whenever the box holds the words, also after the line is closed and reopened. */}
                          {commentHeld(s.seq) && commentUnsure?.read === "running" && (
                            <StillRunningLine onCheck={() => recheckComment()} className="text-[11px] text-amber-700 dark:text-amber-300">
                              The server did not answer, and the call&apos;s comments read again do not show this comment yet, but it may still
                              be on its way. Send waits until it has had time to arrive, so the rep is not told twice.
                            </StillRunningLine>
                          )}
                          {commentHeld(s.seq) && commentUnsure && commentUnsure.read !== "running" && (
                            <span role="alert" className="block text-[11px] text-amber-700 dark:text-amber-300">
                              {commentHeldLine(commentUnsure)}
                              {commentShut(s.seq) && (
                                <>
                                  {" "}
                                  <button type="button" disabled={commentRetrying} onClick={() => void recheckComment()} className="underline disabled:opacity-50">
                                    {commentRetrying ? "Reading…" : "Try again"}
                                  </button>
                                </>
                              )}
                            </span>
                          )}
                        </span>
                      )}
                      {commented?.seq === s.seq && <span role={commented.ok ? "status" : "alert"} className="mt-0.5 block text-[11px] text-secondary">{commented.text}</span>}
                      {asking === s.seq && (
                        <span className="mt-1 flex flex-wrap items-center gap-2">
                          <input
                            autoFocus
                            value={ask}
                            maxLength={120}
                            onChange={(e) => setAsk(e.currentTarget.value)}
                            placeholder="What they asked for, in a few words"
                            aria-label="Feature request"
                            className="min-w-0 flex-1 rounded-lg border border-default bg-base px-2 py-1 text-xs text-primary"
                          />
                          <button type="button" disabled={askBusy || !ask.trim()} onClick={() => void fileRequest(s.seq, secondsOf(s) === null ? null : Math.round(secondsOf(s)! * 1000))} className="rounded-lg bg-brand px-2.5 py-1 text-xs font-semibold text-black disabled:opacity-50">
                            {askBusy ? "Saving…" : "Save request"}
                          </button>
                          <button type="button" disabled={askBusy} onClick={() => setAsking(null)} className="text-xs text-muted hover:text-primary">Cancel</button>
                        </span>
                      )}
                      {asked?.seq === s.seq && <span role="status" className={`mt-0.5 block text-[11px] ${asked.ok ? "text-secondary" : "text-primary"}`}>{asked.text}</span>}
                      {showOriginal === s.seq && marks.get(s.seq) && (
                        <span className="mt-0.5 block rounded bg-base px-2 py-1 text-xs text-muted">
                          Originally: “{marks.get(s.seq)!.original}” · corrected{marks.get(s.seq)!.editedByName ? ` by ${marks.get(s.seq)!.editedByName}` : ""}{" "}
                          {new Date(marks.get(s.seq)!.editedAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })}
                          {marks.get(s.seq)!.count > 1 ? ` (${marks.get(s.seq)!.count} corrections)` : ""}
                        </span>
                      )}
                    </>
                  )}
                </p>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
