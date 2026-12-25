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
import { COMMENT_NO_ANSWER_UNCHECKED } from "@/components/remote-sales/RemoteCallComments";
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
  // A line comment whose save got no answer: Send waits on that line until the words change, so the rep is never told
  // twice by one stray press (supervisor round 31, as the call's comments panel does).
  // `line` is what was said about it, so the reason can stay on screen when another line has taken its place.
  const [commentUnsure, setCommentUnsure] = useState<{ seq: number; text: string; line: string } | null>(null);
  const commentHeld = (seq: number) => commentUnsure !== null && commentUnsure.seq === seq && draftOf(seq).trim() === commentUnsure.text;
  const [commented, setCommented] = useState<{ seq: number; ok: boolean; text: string } | null>(null);
  const sendComment = async (seq: number, atS: number) => {
    if (!draftOf(seq).trim() || commentBusy || commentHeld(seq)) return;
    const sent = draftOf(seq).trim();
    setCommentBusy(true);
    try {
      const r = await sendJson("/api/coach/sales-session/pitch-recordings/comment", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId, timestampS: Math.floor(atS), body: sent, sendToRep: true, visibility: "everyone", mentions: [] }),
      });
      const j = (r.j ?? {}) as { error?: string; notified?: boolean };
      // No answer: the comment may be saved and the rep told, so sending again posted it twice (supervisor round 28).
      // The call's comments panel is asked to read again, but this line cannot learn whether that read worked, so it
      // says to check and claims no read (supervisor: "read again" was said over a read that had failed). The words stay.
      if (r.unknown) {
        setCommentUnsure({ seq, text: sent, line: COMMENT_NO_ANSWER_UNCHECKED });
        setCommented({ seq, ok: false, text: COMMENT_NO_ANSWER_UNCHECKED });
        window.dispatchEvent(new Event(CALL_COMMENTS_CHANGED));
        return;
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
  // A refresh with no answer: the notes' build time before the press, and what the last check of them found. "waiting":
  // not checked yet; "absent": read, not rewritten yet; "failed": the read failed (sweep 2026-12-25). It said "Reload the
  // call in a minute", which threw away any comment being typed on a line.
  const [refreshUnsure, setRefreshUnsure] = useState<{ builtAt: string | null; read: "waiting" | "absent" | "failed" } | null>(null);
  const checkNotes = async (builtAt: string | null): Promise<void> => {
    let now: string | null | undefined;
    try {
      const res = await fetch(`/api/coach/sales-session/${sessionId}/transcript-edit`, { cache: "no-store" });
      now = res.ok ? (((await res.json()) as { notesBuiltAt?: string | null }).notesBuiltAt ?? null) : undefined;
    } catch {
      now = undefined;
    }
    if (now === undefined) return setRefreshUnsure({ builtAt, read: "failed" });
    if (now && (!builtAt || Date.parse(now) > Date.parse(builtAt))) {
      setNotesBuiltAt(now);
      setRefreshUnsure(null);
      setNote("The AI notes were rewritten from the corrected transcript. They show the next time this call is opened.");
      return;
    }
    setRefreshUnsure({ builtAt, read: "absent" });
  };
  const refreshNotes = async () => {
    setRefreshing("sending");
    setNote(null);
    const builtAt = notesBuiltAt;
    const r = await sendJson(`/api/coach/sales-session/${sessionId}/transcript-edit`, { method: "PUT" });
    // No answer: the refresh may be running already, and each one is several paid AI calls with no guard against a
    // second, so a plain "Try again" could pay twice (round 28 sweep). The button is held; Check the notes reads whether
    // they were rewritten, and "Refresh again anyway" asks once more on purpose (sweep 2026-12-25).
    if (r.unknown) {
      setRefreshUnsure({ builtAt, read: "waiting" });
      setRefreshing("sent");
      return;
    }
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
                <LoadFailedLine onRetry={() => checkNotes(refreshUnsure.builtAt)} className="text-xs text-amber-700 dark:text-amber-300">
                  The server did not answer, so the notes may be refreshing already, and they could not be read to check. Each refresh is several paid AI calls, so asking again could pay twice.
                </LoadFailedLine>
              ) : (
                <div role="status" className="flex flex-wrap items-center gap-2 text-xs text-amber-700 dark:text-amber-300">
                  <span>
                    {refreshUnsure.read === "waiting"
                      ? "The server did not answer, so the notes may be refreshing already. A refresh takes about a minute and is several paid AI calls: press Check the notes to read whether they were rewritten before asking again."
                      : "The notes read just now have not been rewritten yet. A refresh takes about a minute, so check again shortly; press Refresh again anyway only if it has been longer: it pays for the AI notes twice if the first refresh is running."}
                  </span>
                  <button type="button" onClick={() => void checkNotes(refreshUnsure.builtAt)} className="rounded-lg border border-default px-2 py-0.5 text-primary hover:bg-base">
                    Check the notes
                  </button>
                  {refreshUnsure.read === "absent" && (
                    <button type="button" onClick={() => void refreshNotes()} className="rounded-lg border border-default px-2 py-0.5 text-primary hover:bg-base">
                      Refresh again anyway
                    </button>
                  )}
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
                            <button type="button" disabled={commentBusy || commentHeld(s.seq) || !comment.trim()} onClick={() => void sendComment(s.seq, secondsOf(s)!)} className="rounded-lg bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white disabled:opacity-50">
                              {commentBusy ? "Sending…" : "Send to the rep"}
                            </button>
                            <button type="button" disabled={commentBusy} onClick={() => setCommenting(null)} className="text-xs text-muted hover:text-primary">Cancel</button>
                            {featureRequests && s.speaker === "customer" && (
                              <button type="button" disabled={commentBusy} onClick={() => { setCommenting(null); setAsking(s.seq); setAsk(""); setAsked(null); }} className="ml-auto text-[11px] text-secondary underline-offset-2 hover:text-primary hover:underline">
                                Flag as a feature request instead
                              </button>
                            )}
                          </span>
                          {/* Reopening the line clears what was said about it, and Send is still off for these words: the
                              reason stays whenever it is (as the call's comments panel does). */}
                          {commentHeld(s.seq) && !(commented?.seq === s.seq && commented.text === commentUnsure?.line) && (
                            <span role="status" className="block text-[11px] text-secondary">
                              This comment may have been saved already. Check the call&apos;s comments, then change the words to save it again.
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
