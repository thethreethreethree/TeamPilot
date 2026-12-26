"use client";

import { leadWords, type Lead } from "@/lib/coach/remote/conversationLead";
import { useCallback, useEffect, useRef, useState, type ReactNode, type SyntheticEvent } from "react";
import { Collapsible } from "@/components/ui/Collapsible";
import Link from "next/link";
import { BookmarkPlus, Download, EyeOff, Pause, Play, RotateCcw, RotateCw, Scissors, Undo2 } from "lucide-react";
import { skipTo } from "@/lib/coach/remote/trim";
import { downloadClip } from "@/lib/coach/remote/downloadClipClient";
import { downloadFile } from "@/lib/http/downloadFile";
import { useIsSalesCoachManager } from "@/lib/hooks/useCurrentUserRole";
import { useCallMediaSession } from "@/lib/hooks/useCallMediaSession";
import { NEW_TAB_TITLE, SIGNED_OUT } from "@/lib/http/signedOut";
import LoadFailedLine from "@/components/ui/LoadFailedLine";
import { answerMayHaveLanded } from "@/lib/http/fetchJson";
import StillRunningLine from "@/components/ui/StillRunningLine";
import { BUSY_RUN_LINE, busyRunSentence, comesBackSentence, lostRunEndsAt, lostVerdict, markLost, startLostRun, stoppedRunLine, type LostRead, type LostRun } from "@/lib/http/lostAnswer";
import { keepRun, readHolds, runOfHold } from "@/lib/http/heldRunStore";

/** The trim route's maxDuration (src/app/api/coach/remote/[id]/trim/route.ts). */
const TRIM_ROUTE_MAX_S = 300;
type TrimTarget = { kind: "trim"; startMs: number; endMs: number } | { kind: "restore"; trimId: string };
/**
 * A trim or a restore whose answer was lost, or a trim of the same section another press is making (sweep 2026-12-26).
 * Each one makes a new transcript version and pays for the whole post-call generation again, so a press that may have
 * landed is read back before another is offered. "running": it may still be going, so Trim it and Restore are held
 * behind a read-only Check again until the route's time from the press is up; "failed": the trims could not be read, so
 * they are held behind a Try again that only reads; "none": read after that time and not done, so the button offers
 * "… again anyway". `busy`: the route's 409 sentence.
 */
type TrimHold = { target: TrimTarget; run: LostRun; phase: "running" | "failed" | "none"; busy: string | null; done: string };
/** The platform stopped the trim's run (504/408): held until the server lets go of it (review round 48). */
export const TRIM_STOPPED = stoppedRunLine("The trim", "Trim it stays off");
const TRIM_DONE = "Trimmed. The AI's reads of this call are being redone without it.";
const RESTORE_DONE = "Restored. The AI's reads of this call are being redone with it.";
/**
 * A held trim or restore is kept in this tab per call (review round 49), so a reload inside its hold keeps Trim it and
 * Restore off. Its key names what was pressed, since the read-back looks for that section or that trim, not for a change
 * from what was on screen; so a kept hold is judged the same after a reload.
 */
const trimHoldScope = (sessionId: string) => `call-trim:${sessionId}`;
const trimHoldKey = (t: TrimTarget) => (t.kind === "trim" ? `trim:${t.startMs}:${t.endMs}` : `restore:${t.trimId}`);
function trimTargetOf(key: string): TrimTarget | null {
  const [kind, a, b] = key.split(":");
  if (kind === "trim" && Number.isFinite(Number(a)) && Number.isFinite(Number(b))) return { kind: "trim", startMs: Number(a), endMs: Number(b) };
  if (kind === "restore" && a) return { kind: "restore", trimId: key.slice("restore:".length) };
  return null;
}
const trimHeldLine = (h: TrimHold): string => {
  const trim = h.target.kind === "trim";
  if (h.phase === "running") {
    return h.busy ?? (h.run.timedOut ? `${TRIM_STOPPED} ${comesBackSentence(lostRunEndsAt(h.run))}` : trim
      ? "The server has not answered yet, so the section may already be trimmed. Use Check again in a minute to read the trims before trimming it again, so it is not done twice."
      : "The server has not answered yet, so the section may already be restored. Use Check again in a minute to read the trims before restoring it again, so it is not done twice.");
  }
  if (h.phase === "failed") {
    return trim
      ? "The server did not answer, so the section may have been trimmed, and the trims could not be read. Use Try again to read them before trimming it again, so it is not done twice."
      : "The server did not answer, so the section may have been restored, and the trims could not be read. Use Try again to read them before restoring it again, so it is not done twice.";
  }
  return trim
    ? "The server did not answer, and the trims read again do not show this section after the time it could take, so it was probably not trimmed. Press Trim it again anyway to trim it."
    : "The server did not answer, and the trims read again still show this section after the time it could take, so it was probably not restored. Press Restore again anyway to restore it.";
};

/**
 * The phone/video call panel on the session page (RSS Phase 2; docs/rss/docs/06-UI-SPEC.md §2-4; Gong F9.2,
 * F9.3, F10.1-F10.6):
 *   · player — play/pause, ±10 s, 1-2× speed;
 *   · talk-time lanes under it, labelled You / Customer (Unclear only when present); tapping a row's label
 *     isolates that speaker (the others are skipped), tapping a bar seeks;
 *   · the stat strip — each number beside the rep's own 30-day average, NEVER a Gong benchmark (docs/04), "—"
 *     with the reason when a stat cannot be measured.
 * Speaker and state are never shown by colour alone: every lane has its word, and isolation reads "only".
 *
 * Listening (RSS Phase 4, Gong F16.10): each stretch actually played is sent to POST /api/coach/remote/:id/listen
 * on pause, seek, end and leaving the page. What counts as "listened" is D8 and is decided at read time.
 *
 * Clip & save (RSS Phase 5, Gong F9.13/F12.5): mark a start and an end on the player, title it, save it to your
 * own library ("Mine") or — managers — the company library. A company item reaches peers only after the rep approves
 * it through the existing team-example consent (the panel files that request when the save says it is needed).
 * `?t=<seconds>` on the page URL positions the player there (search hits and library items link this way).
 *
 * Renders, never derives: numbers and lanes come from GET /api/coach/remote/:id/stats (the pipeline's own read).
 * `registerSeek` hands the page a function to play from a second, so the transcript and tracker chips can drive
 * this player without owning it.
 */
type Lanes = { rep: [number, number][]; customer: [number, number][]; unknown: [number, number][] };
type Stats = {
  talkRatioTime: number | null;
  longestRepMonologueMs: number;
  longestCustomerStoryMs: number;
  interactivity: number | null;
  patienceMs: number | null;
  repQuestionsPerHour: number | null;
  repWpm?: number | null;
};
type Wire =
  | { remote: false }
  | { remote: true; measurable: false; untimed: number }
  | {
      remote: true;
      measurable: true;
      estimated: boolean;
      untimed: number;
      stats: Stats;
      lanes: Lanes;
      averages: (Partial<Stats> & { sessions: number }) | null;
      /** The viewer is the call's rep. False: a manager reading a rep's call, whose averages are the rep's. */
      ownCall?: boolean;
      audioUrl: string | null;
      /** Review 2026-12-13: the call has trims and its silenced copy isn't made yet — no link until it is. */
      audioPreparing?: boolean;
      /** The trims couldn't be read, so no link was handed out. */
      audioUnchecked?: boolean;
      /** A recording stored as an outside link with cut sections: it can't be silenced, so it isn't played here. */
      audioWithheld?: boolean;
      /** C-CI-04: the recording is an uploaded video file, played as video (faces, slides). Absent from an older server. */
      audioIsVideo?: boolean;
      /** F9.6 (2026-11-26): the rep's questions with their times. Absent from an older server. */
      questions?: Array<{ atMs: number; text: string }>;
      /** C-CI-26: the customer's questions, by the same rule. Absent from an older server. */
      customerQuestions?: Array<{ atMs: number; text: string }>;
      /** F9.6 (2026-11-26): the rep's filler words. Absent from an older server. */
      fillers?: { moments: Array<{ atMs: number; count: number; text: string }>; total: number; perRepMinute: number | null };
      /** C-CI-110: who led the conversation; null when too little to judge. Absent from an older server. */
      lead?: Lead | null;
    };

const SPEEDS = [1, 1.25, 1.5, 2] as const;
const LANE_LABEL = { rep: "You", customer: "Customer", unknown: "Unclear" } as const;
const LANE_FILL = { rep: "bg-ember-400", customer: "bg-emerald-500", unknown: "bg-sky-500" } as const;
/** A clip save with no answer (supervisor round 28): each save makes a new clip, so pressing again could make two. The
 *  held line says which, from the library read again (supervisor round 39, broken 2). */
const clipHeldLine = (read: boolean, lib: string) =>
  read
    ? `The server did not answer, and this clip is not in ${lib} read just now, so it was probably not saved: pressing Save clip again anyway sends it once more.`
    : `The server did not answer, so the clip may have been saved, and ${lib} could not be read again. Check in a moment: saving it again would make two clips if the first one went.`;
/** A whole call is kept once per folder (the route reuses it), so saving it again is harmless. */
const CALL_NO_ANSWER = "The server did not answer, so the call may have been saved. Saving it again keeps one copy, not two.";
// The playback-speed chip's two states. The selected chip is a brand-red fill with dark ink; an unselected chip has
// no fill and takes text-primary only on hover — the two never sit on one element (theme-audit's red + text-primary
// rule), so they are kept as separate classes rather than one template the audit reads as a single element.
const SPEED_ON = "bg-ember-400 text-ink-950";
const SPEED_OFF = "text-muted hover:text-primary";

/** Automatic asks for a call's silenced copy before the panel stops and offers Try again. */
const MAX_COPY_ASKS = 2;
const mmss = (ms: number) => {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

export function RemoteCallPanel({
  sessionId,
  registerSeek,
  simple = false,
  coaching = false,
}: {
  sessionId: string;
  registerSeek?: (seek: ((seconds: number) => void) | null) => void;
  /**
   * Macro Mode (General Sales Interface PDF, founder 2026-11-25): the picture's player only — play, 15-second skips,
   * speed and the talk lanes. Downloads, clips, trimming and the stat tiles are in the full call page.
   */
  simple?: boolean;
  /** Coaching mode's call page (founder edits 2026-12-18): the clip/folder/note row and the stat tiles start collapsed. */
  coaching?: boolean;
}) {
  const [wire, setWire] = useState<Wire | null>(null);
  // Bumped to read the stats again: after the silenced copy is made, and after a trim changes which copy applies.
  const [statsRead, setStatsRead] = useState(0);
  /** The failed first read's status (0: no answer at all); null while nothing failed. */
  const [statsFailed, setStatsFailed] = useState<number | null>(null);
  // "made": the server answered that the copy exists; wait for the stats read it triggered before asking again.
  const [copyState, setCopyState] = useState<"idle" | "making" | "made" | "failed">("idle");
  // C-CI-72: the company's own norms beside the rep's — team and top performers, unnamed (team-norms route).
  const [norms, setNorms] = useState<{ team: Partial<Record<string, number | null>> | null; top: Partial<Record<string, number | null>> | null } | null>(null);
  // The call's player: an <audio>, or a <video> when the recording is a video file (C-CI-04); both drive the same controls.
  const audio = useRef<HTMLMediaElement>(null);
  // A file stored as video that has no picture (some phones tag a voice memo video/3gpp) shows no empty frame.
  const [noPicture, setNoPicture] = useState(false);
  // Lock screen / car controls while the call plays (F30.8). A neutral title: a lock screen is visible to anyone nearby,
  // so the customer's name is never shown there.
  useCallMediaSession(audio, { title: "Recorded call", artist: "ELOSTATE", ready: !!(wire && "audioUrl" in wire && wire.audioUrl) });
  const [at, setAt] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<number>(1);
  const [only, setOnly] = useState<keyof Lanes | null>(null);
  // Listen tracking: where the current played stretch began, and the last position seen while playing.
  const isManager = useIsSalesCoachManager();
  const [downloadNote, setDownloadNote] = useState<string | null>(null);
  // F9.13 (2026-12-07): a marked clip, cut to MP3 on the server (download route, kind=clip).
  const [clipDownloading, setClipDownloading] = useState(false);
  const [clipStart, setClipStart] = useState<number | null>(null);
  const [clipEnd, setClipEnd] = useState<number | null>(null);
  const [clipTitle, setClipTitle] = useState("");
  const [saveNote, setSaveNote] = useState<string | null>(null);
  // A save that failed or may not have gone through is announced as an alert; a saved one as a status.
  const [saveNoteAlert, setSaveNoteAlert] = useState(false);
  const [saving, setSaving] = useState(false);
  // A clip whose save got no answer and was not seen in the library: while the marks and title are the ones sent, its
  // Save button reads "Save clip again anyway" when the library was read and does not list it, and waits with Try again
  // when it could not be read, so one press cannot save it twice by accident and the same clip can still be saved
  // (supervisor round 39, broken 2: the only way out was to change the title or the marks). A ref stops a double click.
  const [clipHeld, setClipHeld] = useState<{ scope: "mine" | "company"; start: number; end: number; title: string; note: string; read: boolean } | null>(null);
  const savingRef = useRef(false);
  // The title as typed now, read when a save answers: a clip retitled while it saved keeps its marks too.
  const clipTitleNow = useRef("");
  useEffect(() => { clipTitleNow.current = clipTitle; }, [clipTitle]);
  const clipIsHeld = (scope: "mine" | "company") =>
    clipHeld !== null && clipHeld.scope === scope && clipStart === clipHeld.start && clipEnd === clipHeld.end && clipTitle.trim() === clipHeld.title;
  // Library save (F12.6 / F9.16): an optional folder name and note; folder names already in use are suggested.
  const [folder, setFolder] = useState("");
  const [saveNoteText, setSaveNoteText] = useState("");
  const [folderNames, setFolderNames] = useState<string[]>([]);
  // Trims (RSS Phase 8, 0284): sections cut from this call. Playback skips them; managers can trim and restore.
  const [trims, setTrims] = useState<Array<{ id: string; startMs: number; endMs: number }>>([]);
  // Trims are a privacy promise (download/route.ts) and the file still holds the cut sections, so the player stays off
  // until the trims are known: never playable while loading, and a failed read says so instead of playing everything.
  const [trimsKnown, setTrimsKnown] = useState<"loading" | "ok" | "failed">("loading");
  // Try again checks the cut sections again (2026-12-24 sweep: the line said only to refresh the page).
  const [trimsAttempt, setTrimsAttempt] = useState(0);
  const [trimNote, setTrimNote] = useState<string | null>(null);
  const [trimBusy, setTrimBusy] = useState(false);
  const [confirmTrim, setConfirmTrim] = useState(false);
  const [trimHold, setTrimHold] = useState<TrimHold | null>(null);
  const trimHoldRef = useRef<TrimHold | null>(null);
  const trimPressingRef = useRef(false);
  const playedFrom = useRef<number | null>(null);
  const trimRangesRef = useRef<Array<{ start_ms: number; end_ms: number }>>([]);
  const lastAt = useRef(0);
  // The recording is signed for an hour. A rep who paused a long call and came back later pressed play or seeked on a
  // dead link and nothing happened (2026-12-15). A failure reads the stats again for a fresh link, at most once per two
  // minutes, and picks up where the rep was; otherwise it says so. The transcript is unaffected either way.
  const audioRefreshedAt = useRef(0);
  const resumeAt = useRef<number | null>(null);
  const [audioFailed, setAudioFailed] = useState(false);
  const onAudioError = (el: HTMLMediaElement) => {
    const now = Date.now();
    if (now - audioRefreshedAt.current < 120_000) {
      setAudioFailed(true);
      return;
    }
    audioRefreshedAt.current = now;
    resumeAt.current = el.currentTime || lastAt.current || null;
    setStatsRead((n) => n + 1);
  };
  // Try again on that line asks for a fresh link at once, past the two-minute limit, and resumes where the rep was
  // (2026-12-24 sweep: the line said to refresh the page, which also lost the rep's place).
  const retryAudio = () => {
    audioRefreshedAt.current = Date.now();
    resumeAt.current = audio.current?.currentTime || lastAt.current || 0;
    setAudioFailed(false);
    setStatsRead((n) => n + 1);
  };

  const flushListen = useCallback(
    (endSeconds: number) => {
      const start = playedFrom.current;
      playedFrom.current = null;
      if (start === null) return;
      const fromMs = Math.round(start * 1000);
      const toMs = Math.round(endSeconds * 1000);
      if (toMs - fromMs < 1000) return; // under a second is a click, not listening
      const url = `/api/coach/remote/${encodeURIComponent(sessionId)}/listen`;
      const body = JSON.stringify({ fromMs, toMs });
      // keepalive so the last stretch still lands when the page is closing.
      void fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body, keepalive: true }).catch(() => {});
    },
    [sessionId],
  );

  useEffect(() => {
    // On leaving: the element may already be detached when React runs this cleanup (in-app navigation), so fall
    // back to the last position seen while playing. flushListen is a no-op when nothing is being played.
    const onHide = () => flushListen(audio.current?.currentTime ?? lastAt.current);
    window.addEventListener("pagehide", onHide);
    return () => {
      window.removeEventListener("pagehide", onHide);
      onHide();
    };
  }, [flushListen]);

  // C-CI-108 (Gong "speaker-coded mention highlighting on the timeline"): the call's tracker hits, from the same route as
  // the tracker chips, placed on the player's timeline in the speaker's lane colour. Hits with no time aren't placed.
  // Not in Macro Mode's player. A failed read leaves the lane out; the chips below still say what was heard.
  const [hits, setHits] = useState<Array<{ name: string; atMs: number; speaker: string; matched: string }>>([]);
  useEffect(() => {
    if (simple) return;
    let live = true;
    fetch(`/api/coach/remote/${encodeURIComponent(sessionId)}/tracker-hits`)
      .then(async (r) => (r.ok ? ((await r.json()) as { hits?: unknown }) : null))
      .then((j) => {
        if (!live || !j || !Array.isArray(j.hits)) return;
        setHits(
          (j.hits as Array<{ name?: unknown; atMs?: unknown; speaker?: unknown; matched?: unknown }>)
            .filter((h) => typeof h.atMs === "number" && Number.isFinite(h.atMs) && h.atMs >= 0)
            .map((h) => ({ name: String(h.name ?? ""), atMs: h.atMs as number, speaker: String(h.speaker ?? "unknown"), matched: String(h.matched ?? "") })),
        );
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [sessionId, simple]);

  // After a clip save with no answer: is this clip (same call, stretch and title) in that library now? False when it
  // isn't listed, null when the library could not be read, so only a clip actually seen is said to be saved.
  const clipInLibrary = async (scope: "mine" | "company", clip: { startMs: number; endMs: number; title: string }): Promise<boolean | null> => {
    try {
      const r = await fetch(`/api/coach/remote/library?scope=${scope}`, { cache: "no-store" });
      if (!r.ok) return null;
      const d = (await r.json()) as { items?: Array<{ sessionId?: string; clip?: { startMs: number; endMs: number; title: string } | null }> };
      return (d.items ?? []).some(
        (i) => i.sessionId === sessionId && !!i.clip && i.clip.startMs === clip.startMs && i.clip.endMs === clip.endMs && i.clip.title === clip.title,
      );
    } catch {
      return null;
    }
  };
  // Clears what is still as sent: marks only while the title is the one sent, and the note only if unchanged.
  const clearSentClip = (sent: { start: number | null; end: number | null; title: string; note: string }) => {
    setClipHeld(null);
    if (clipTitleNow.current.trim() === sent.title) {
      setClipStart((v) => (v === sent.start ? null : v));
      setClipEnd((v) => (v === sent.end ? null : v));
    }
    setClipTitle((t) => (t.trim() === sent.title ? "" : t));
    setSaveNoteText((t) => (t.trim() === sent.note ? "" : t));
  };
  // After no answer, and from Try again: the library is read again. Seen there, the clip was saved; otherwise it is held.
  const settleClip = async (h: { scope: "mine" | "company"; start: number; end: number; title: string; note: string }) => {
    const found = await clipInLibrary(h.scope, { startMs: Math.round(h.start * 1000), endMs: Math.round(h.end * 1000), title: h.title });
    if (found) {
      setSaveNoteAlert(false);
      setSaveNote(`The server did not answer, but the clip is in ${h.scope === "company" ? "the company library" : "your library"}, so it was saved.`);
      clearSentClip(h);
      return;
    }
    setClipHeld({ ...h, read: found === false });
  };

  // Folder names already in use (yours, and the company's) for the save row's suggestions. Not in Macro Mode's player.
  useEffect(() => {
    if (simple) return;
    let live = true;
    Promise.all(
      (["mine", "company"] as const).map((scope) =>
        fetch(`/api/coach/remote/library?scope=${scope}`, { cache: "no-store" })
          .then((r) => (r.ok ? r.json() : null))
          // Archived folders (0346), and folders inside one (0353), aren't offered as places to save. Names are paths.
          .then((j: { folders?: Array<{ name: string; archived?: boolean; insideArchived?: boolean }> } | null) => (j?.folders ?? []).filter((f) => !f.archived && !f.insideArchived).map((f) => f.name))
          .catch(() => [] as string[]),
      ),
    ).then((lists) => live && setFolderNames([...new Set(["Listen later", ...lists.flat()])].sort()));
    return () => {
      live = false;
    };
  }, [simple]);

  useEffect(() => {
    let live = true;
    let status = 0;
    fetch(`/api/coach/remote/${encodeURIComponent(sessionId)}/stats`)
      .then(async (r) => {
        status = r.status;
        return r.ok ? ((await r.json()) as Wire) : null;
      })
      .then((w) => {
        if (live && w) {
          setWire(w);
          setStatsFailed(null);
        }
        // A re-read for a fresh recording link that came back empty: say so rather than leave a dead player.
        else if (live && resumeAt.current !== null) setAudioFailed(true);
        // The first read failed: say so with a retry, rather than a page with no recording and no reason (review 2026-12-21).
        else if (live) setStatsFailed(status);
      })
      .catch(() => {
        if (live && resumeAt.current !== null) setAudioFailed(true);
        else if (live) setStatsFailed(status);
      });
    return () => {
      live = false;
    };
  }, [sessionId, statsRead]);

  // A call with trims plays only its silenced copy (review 2026-12-13); when the server says it isn't made yet, ask for
  // it once, then read the stats again for its link.
  const preparing = !!(wire && "audioPreparing" in wire && wire.audioPreparing);
  // Review 2026-12-13: the request's result must not hang on this effect's cleanup — setting "making" re-runs the effect,
  // and a cleanup flag dropped every answer, leaving "Preparing…" up for good. The request is guarded by a ref instead,
  // its answer is applied unless the panel is gone (the panel is keyed by call, so a new call is a new panel), and the
  // automatic asks are capped: a copy made but still reported as preparing says so rather than asking forever.
  const asking = useRef(false);
  const asks = useRef(0);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    if (!preparing || copyState !== "idle" || asking.current) return;
    if (asks.current >= MAX_COPY_ASKS) {
      setCopyState("failed");
      return;
    }
    asking.current = true;
    asks.current += 1;
    setCopyState("making");
    fetch(`/api/coach/remote/${encodeURIComponent(sessionId)}/trimmed-audio`, { method: "POST" })
      .then((r) => {
        asking.current = false;
        if (!mounted.current) return;
        if (!r.ok) return setCopyState("failed");
        setCopyState("made");
        setStatsRead((n) => n + 1);
      })
      .catch(() => {
        asking.current = false;
        if (mounted.current) setCopyState("failed");
      });
  }, [preparing, copyState, sessionId]);
  // The cut-sections check could not run on the first read: ask again from here, rather than "Refresh to try again",
  // which reloaded the whole page (2026-12-24 sweep). The answer replaces the panel's read only while this panel is up.
  const recheckAudio = async () => {
    try {
      const r = await fetch(`/api/coach/remote/${encodeURIComponent(sessionId)}/stats`);
      if (!r.ok) return;
      const w = (await r.json()) as Wire;
      if (mounted.current) setWire(w);
    } catch {
      // The line stays and says the check still did not run.
    }
  };
  // The stats read after a made copy has landed: if it still says preparing, the next ask may go (capped above).
  useEffect(() => {
    setCopyState((c) => (c === "made" ? "idle" : c));
  }, [wire]);

  // C-CI-100: the objections on this call (the tracker's own rows), full page only. null = not loaded or failed.
  const [objections, setObjections] = useState<{ state: "not_read" | "unusable" | "read"; items: Array<{ type: string; label: string; handled: boolean; atMs: number | null }> } | null>(null);
  useEffect(() => {
    if (simple) return;
    let live = true;
    fetch(`/api/coach/remote/${sessionId}/objections`, { cache: "no-store" })
      .then(async (r) => (r.ok ? await r.json() : null))
      .then((j) => {
        if (live && j && Array.isArray(j.items)) setObjections(j);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [simple, sessionId]);

  useEffect(() => {
    if (simple) return;
    let live = true;
    fetch("/api/coach/remote/team-norms", { cache: "no-store" })
      .then(async (r) => (r.ok ? ((await r.json()) as { team: Record<string, number | null> | null; top: Record<string, number | null> | null }) : null))
      .then((j) => {
        if (live && j) setNorms({ team: j.team, top: j.top });
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [simple]);

  useEffect(() => {
    let live = true;
    fetch(`/api/coach/remote/${encodeURIComponent(sessionId)}/trim`)
      .then(async (r) => {
        if (!r.ok) throw new Error(String(r.status));
        const j = (await r.json()) as { trims?: unknown };
        if (!Array.isArray(j.trims)) throw new Error("shape");
        return j.trims as Array<{ id: string; startMs: number; endMs: number }>;
      })
      .then((t) => {
        if (!live) return;
        setTrims(t);
        setTrimsKnown("ok");
      })
      .catch(() => live && setTrimsKnown("failed"));
    return () => {
      live = false;
    };
  }, [sessionId, trimsAttempt]);

  const trimRanges = trims.map((t) => ({ start_ms: t.startMs, end_ms: t.endMs }));
  useEffect(() => {
    trimRangesRef.current = trims.map((t) => ({ start_ms: t.startMs, end_ms: t.endMs }));
  }, [trims]);

  const putTrimHold = (h: TrimHold | null) => {
    const before = trimHoldRef.current;
    trimHoldRef.current = h;
    setTrimHold(h);
    // unsaved-result: none (a trim or restore is a saved edit of the recording, not an AI answer)
    if (before && (!h || trimHoldKey(before.target) !== trimHoldKey(h.target))) keepRun(trimHoldScope(sessionId), trimHoldKey(before.target), null);
    if (h) keepRun(trimHoldScope(sessionId), trimHoldKey(h.target), h.phase !== "none" ? h.run : null, h.busy != null);
  };
  useEffect(() => {
    if (trimHoldRef.current) return;
    const kept = Object.entries(readHolds(trimHoldScope(sessionId)));
    for (const [key, hold] of kept) {
      const target = trimTargetOf(key);
      if (!target) continue;
      const h: TrimHold = { target, run: runOfHold(hold), phase: "running", busy: hold.busy ? BUSY_RUN_LINE : null, done: target.kind === "trim" ? TRIM_DONE : RESTORE_DONE };
      trimHoldRef.current = h;
      setTrimHold(h);
      return;
    }
  }, [sessionId]);
  // A trim or restore that went through: the trims as they now stand, its sentence, and the audio link read again.
  const trimApplied = (list: Array<{ id: string; startMs: number; endMs: number }>, done: string, target: TrimTarget) => {
    setTrims(list);
    setTrimNote(done);
    // A new trim or a restore changes which silenced copy applies: read the audio link again.
    setStatsRead((n) => n + 1);
    if (target.kind === "trim") {
      setClipStart(null);
      setClipEnd(null);
      setConfirmTrim(false);
    }
  };
  // After a lost answer: the trims read again. A trim landed when its section is among them; a restore when its trim is not.
  const readTrimsBack = async (h: TrimHold): Promise<LostRead> => {
    try {
      const r = await fetch(`/api/coach/remote/${encodeURIComponent(sessionId)}/trim`, { cache: "no-store" });
      if (!r.ok) return "failed";
      const j = (await r.json()) as { trims?: unknown };
      if (!Array.isArray(j.trims)) return "failed";
      const list = j.trims as Array<{ id: string; startMs: number; endMs: number }>;
      const t = h.target;
      const landed = t.kind === "trim" ? list.some((x) => x.startMs === t.startMs && x.endMs === t.endMs) : !list.some((x) => x.id === t.trimId);
      if (!landed) return "none";
      trimApplied(list, h.done, t);
      return "new";
    } catch {
      return "failed";
    }
  };
  const settleTrim = (h: TrimHold, read: LostRead) => {
    if (trimHoldRef.current !== h) return;
    const v = lostVerdict(read, h.run);
    if (v === "new") return putTrimHold(null);
    putTrimHold({ ...h, phase: v });
  };
  const checkTrim = async () => {
    const h = trimHoldRef.current;
    if (!h || h.phase === "none") return;
    settleTrim(h, await readTrimsBack(h));
  };
  // A running hold reads the trims again once the route's time from the press is up, so the buttons are freed then.
  useEffect(() => {
    if (!trimHold || trimHold.phase !== "running") return;
    const t = setTimeout(() => void checkTrim(), Math.max(0, lostRunEndsAt(trimHold.run) - Date.now()) + 50);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- checkTrim reads the hold from its ref
  }, [trimHold]);
  const trimHeld = trimHold !== null && trimHold.phase !== "none";
  const sendTrim = async (target: TrimTarget, done: string) => {
    if (trimPressingRef.current || (trimHoldRef.current && trimHoldRef.current.phase !== "none")) return;
    trimPressingRef.current = true;
    setTrimBusy(true);
    setTrimNote(null);
    putTrimHold(null);
    const run = startLostRun(TRIM_ROUTE_MAX_S);
    const body = target.kind === "trim" ? { startMs: target.startMs, endMs: target.endMs } : { restoreTrimId: target.trimId };
    try {
      let r: Response;
      try {
        r = await fetch(`/api/coach/remote/${encodeURIComponent(sessionId)}/trim`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        });
      } catch {
        // No answer: it may have gone through (sweep 2026-12-26: this said "Nothing was changed", and a second press
        // trimmed again and paid for the AI's reads twice). Read the trims before offering it again.
        const h: TrimHold = { target, run, phase: "running", busy: null, done };
        putTrimHold(h);
        return settleTrim(h, await readTrimsBack(h));
      }
      const j = (await r.json().catch(() => null)) as { trims?: Array<{ id: string; startMs: number; endMs: number }>; already?: boolean; error?: string; building?: boolean } | null;
      const busy = busyRunSentence(r.status, j);
      if (busy) return putTrimHold({ target, run, phase: "running", busy, done });
      if ((r.ok && !Array.isArray(j?.trims)) || answerMayHaveLanded(r.status, j)) {
        // A trim holds a run claim; a restore takes none, so there a 504 only says the function ended (review round 48).
        const h: TrimHold = { target, run: markLost(run, r.status, target.kind === "trim"), phase: "running", busy: null, done };
        putTrimHold(h);
        return settleTrim(h, await readTrimsBack(h));
      }
      if (!r.ok) {
        setTrimNote(j?.error ?? "That didn't work. Nothing was changed.");
        return;
      }
      trimApplied(j?.trims ?? [], j?.already ? "That section was already trimmed, so nothing more was done." : done, target);
    } finally {
      trimPressingRef.current = false;
      setTrimBusy(false);
    }
  };

  const seek = useCallback((seconds: number) => {
    const el = audio.current;
    if (!el) return;
    const jump = skipTo(Math.max(0, seconds) * 1000, trimRangesRef.current);
    el.currentTime = jump === null ? Math.max(0, seconds) : jump / 1000;
    setAt(el.currentTime);
    void el.play().catch(() => {});
  }, []);

  useEffect(() => {
    registerSeek?.(seek);
    return () => registerSeek?.(null);
  }, [registerSeek, seek]);

  if (!wire && statsFailed !== null) {
    // Trying again can't fix a signed-out or refused read, so those say what can (supervisor 2026-12-21).
    if (statsFailed === 401 || statsFailed === 403 || statsFailed === 404) {
      return (
        <section role="alert" className="rounded-2xl border border-default bg-base p-4 text-xs text-secondary">
          {statsFailed === 401 ? (
            <>
              {SIGNED_OUT}{" "}
              {/* A new tab (founder 2026-12-24), so this call page and anything typed on it (a note, a comment) stay;
                  Try again beside it loads the recording once signed in there. Before, it left the page in the same tab. */}
              <a
                href={`/sales-coach/login?next=${encodeURIComponent(typeof window === "undefined" ? "/dashboard" : window.location.pathname + window.location.search)}`}
                target="_blank"
                rel="noopener"
                title={NEW_TAB_TITLE}
                className="text-brand underline underline-offset-2"
              >
                Sign in
              </a>
              , then{" "}
              <button type="button" onClick={() => { setStatsFailed(null); setStatsRead((n) => n + 1); }} className="font-semibold text-primary hover:underline">
                Try again
              </button>
              .
            </>
          ) : (
            "This call's recording and stats aren't available to you."
          )}
        </section>
      );
    }
    return (
      <section role="alert" className="rounded-2xl border border-default bg-base p-4 text-xs text-secondary">
        Couldn&apos;t load this call&apos;s recording and stats.{" "}
        <button type="button" onClick={() => { setStatsFailed(null); setStatsRead((n) => n + 1); }} className="font-semibold text-primary hover:underline">
          Try again
        </button>
      </section>
    );
  }
  if (!wire || !wire.remote) return null;
  if (!wire.measurable) {
    return (
      <section className="rounded-2xl border border-default bg-base p-4 text-xs text-muted">
        This call&apos;s transcript has no timing yet, so who spoke when can&apos;t be shown.
      </section>
    );
  }

  const { stats, lanes, averages } = wire;
  const avgWho = wire.ownCall === false ? "rep's" : "your";
  // A manager reading a rep's call: the rep's lane is "Rep", not "You" (supervisor 2026-12-21), in its label, its play
  // button and every bar's spoken name.
  const laneLabel = (side: keyof typeof LANE_LABEL) => (side === "rep" && wire.ownCall === false ? "Rep" : LANE_LABEL[side]);
  const own = wire.ownCall !== false;
  const ends = [...lanes.rep, ...lanes.customer, ...lanes.unknown].map(([, e]) => e);
  const totalMs = Math.max(1, ...ends);
  const sides = (["rep", "customer", "unknown"] as const).filter((s) => s !== "unknown" || lanes.unknown.length > 0);

  const onTime = (el: HTMLMediaElement) => {
    setAt(el.currentTime);
    if (!el.seeking) lastAt.current = el.currentTime;
    // A trimmed section is never heard: jump past it (and past any trim right after it).
    const past = skipTo(el.currentTime * 1000, trimRanges);
    if (past !== null) {
      el.currentTime = past / 1000;
      return;
    }
    if (!only || el.paused) return;
    // Isolation: skip to the chosen speaker's next stretch; stop after their last.
    const ms = el.currentTime * 1000;
    const inside = lanes[only].some(([s, e]) => ms >= s && ms < e);
    if (inside) return;
    const next = lanes[only].find(([s]) => s > ms);
    if (next) el.currentTime = next[0] / 1000;
    else el.pause();
  };

  const tile = (label: string, value: string, avg: string | null, why?: string, norm?: string | null) => (
    <div className="rounded-lg border border-default p-2" title={why}>
      <span className="block text-[10px] text-muted">{label}</span>
      <span className="block text-base font-semibold tabular-nums text-primary">{value}</span>
      <span className="block text-[10px] text-muted">{avg === null ? "no average yet" : `${avgWho} avg ${avg}`}</span>
      {norm ? <span className="block text-[10px] text-muted">{norm}</span> : null}
    </div>
  );
  // C-CI-72: "team X · top Y" from the team-norms route; each part only when the company has enough people for it.
  const normLine = (key: string, fmt: (x: number) => string) => {
    const t = norms?.team?.[key];
    const p = norms?.top?.[key];
    const parts = [t != null ? `team ${fmt(t)}` : null, p != null ? `top ${fmt(p)}` : null].filter(Boolean);
    return parts.length ? parts.join(" · ") : null;
  };
  const pct = (x: number | null | undefined) => (x == null ? "—" : `${Math.round(x * 100)}%`);
  const sec = (x: number | null | undefined) => (x == null ? "—" : `${(x / 1000).toFixed(1)} s`);
  const num = (x: number | null | undefined) => (x == null ? "—" : String(Math.round(x * 10) / 10));
  const a = averages;
  const skip = simple ? 15 : 10;
  // The player's props, shared by the <audio> and, for an uploaded video (C-CI-04), the <video>.
  const mediaProps = {
    ref: (el: HTMLMediaElement | null) => {
      audio.current = el;
    },
    // No one-click "Download" in the player menu: a call with trims must not leave as a file (review 2026-12-13).
    controlsList: "nodownload",
    preload: "metadata" as const,
    onTimeUpdate: (e: SyntheticEvent<HTMLMediaElement>) => onTime(e.currentTarget),
    onPlay: () => setPlaying(true),
    onPause: (e: SyntheticEvent<HTMLMediaElement>) => {
      setPlaying(false);
      flushListen(e.currentTarget.currentTime);
    },
    onPlaying: (e: SyntheticEvent<HTMLMediaElement>) => {
      if (playedFrom.current === null) playedFrom.current = e.currentTarget.currentTime;
    },
    onSeeking: () => flushListen(lastAt.current),
    onSeeked: (e: SyntheticEvent<HTMLMediaElement>) => {
      lastAt.current = e.currentTarget.currentTime;
      if (!e.currentTarget.paused) playedFrom.current = e.currentTarget.currentTime;
    },
    onEnded: (e: SyntheticEvent<HTMLMediaElement>) => flushListen(e.currentTarget.currentTime),
    onError: (e: SyntheticEvent<HTMLMediaElement>) => onAudioError(e.currentTarget),
    onLoadedMetadata: (e: SyntheticEvent<HTMLMediaElement>) => {
      setAudioFailed(false);
      const el = e.currentTarget;
      if (typeof HTMLVideoElement !== "undefined" && el instanceof HTMLVideoElement) setNoPicture(el.videoWidth === 0);
      if (resumeAt.current !== null) {
        el.currentTime = resumeAt.current;
        setAt(resumeAt.current);
        resumeAt.current = null;
        return;
      }
      const t = Number(new URLSearchParams(window.location.search).get("t"));
      if (Number.isFinite(t) && t > 0) {
        el.currentTime = t;
        setAt(t);
      }
    },
  };

  return (
    <section className="rounded-2xl border border-default bg-base p-4 space-y-3" aria-label="Call">
      {wire.audioWithheld ? (
        <p role="status" className="rounded-lg border border-default bg-surface px-3 py-2 text-xs text-secondary">
          This recording has cut sections and is stored outside EloState, so it can&apos;t be played here without them. The transcript below is unaffected.
        </p>
      ) : wire.audioUnchecked ? (
        <LoadFailedLine onRetry={recheckAudio} className="rounded-lg border border-default bg-surface px-3 py-2 text-xs text-secondary">
          Couldn&apos;t check this recording for cut sections, so it won&apos;t play until it can. The transcript below is unaffected.
        </LoadFailedLine>
      ) : wire.audioPreparing ? (
        <p role="status" className="rounded-lg border border-default bg-surface px-3 py-2 text-xs text-secondary">
          {copyState === "failed"
              ? (
                <>
                  Couldn&apos;t prepare the recording without its cut sections.{" "}
                  <button type="button" onClick={() => { asks.current = 0; setCopyState("idle"); }} className="font-semibold text-primary hover:underline">Try again</button>
                </>
              )
              : "Preparing the recording without its cut sections — this takes a moment for a long call."}
        </p>
      ) : wire.audioUrl && trimsKnown === "failed" ? (
        <LoadFailedLine onRetry={() => { setTrimsKnown("loading"); setTrimsAttempt((n) => n + 1); }} className="rounded-lg border border-default bg-surface px-3 py-2 text-xs text-secondary">
          Couldn&apos;t check this recording for cut sections, so it won&apos;t play until it can. The transcript below is unaffected.
        </LoadFailedLine>
      ) : wire.audioUrl && trimsKnown !== "ok" ? (
        <p role="status" className="rounded-lg border border-default bg-surface px-3 py-2 text-xs text-secondary">
          Loading the recording…
        </p>
      ) : wire.audioUrl ? (
        <div>
          {wire.audioIsVideo ? (
            // C-CI-04: an uploaded video plays as video, so faces and shared slides are seen; the same handlers as audio.
            // eslint-disable-next-line jsx-a11y/media-has-caption -- the transcript below is the caption.
            <video
              {...mediaProps}
              src={wire.audioUrl}
              controls
              playsInline
              aria-label="Call recording (video)"
              className={noPicture ? "h-0 w-full" : "mb-2 max-h-[60vh] w-full rounded-lg bg-black"}
            />
          ) : (
            // eslint-disable-next-line jsx-a11y/media-has-caption -- the transcript below is the caption.
            <audio {...mediaProps} src={wire.audioUrl} />
          )}
          {audioFailed && <LoadFailedLine onRetry={retryAudio} className="mt-1 text-xs text-secondary">Couldn&apos;t play the recording. The transcript below is unaffected.</LoadFailedLine>}
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => seek(at - skip)} aria-label={`Back ${skip} seconds`} className="rounded-lg border border-default p-2 text-muted hover:text-primary">
              <RotateCcw className="h-4 w-4" aria-hidden />
            </button>
            <button
              type="button"
              onClick={() => (audio.current?.paused ? void audio.current.play().catch(() => {}) : audio.current?.pause())}
              aria-label={playing ? "Pause" : "Play"}
              className="rounded-lg bg-ember-400 p-2 text-ink-950"
            >
              {playing ? <Pause className="h-4 w-4" aria-hidden /> : <Play className="h-4 w-4" aria-hidden />}
            </button>
            <button type="button" onClick={() => seek(at + skip)} aria-label={`Forward ${skip} seconds`} className="rounded-lg border border-default p-2 text-muted hover:text-primary">
              <RotateCw className="h-4 w-4" aria-hidden />
            </button>
            <span className="text-xs tabular-nums text-muted">
              {mmss(at * 1000)} / {mmss(totalMs)}
            </span>
            <div className="ml-auto flex gap-1" role="group" aria-label="Speed">
              {SPEEDS.map((s) => (
                <button
                  key={s}
                  type="button"
                  aria-pressed={speed === s}
                  onClick={() => {
                    setSpeed(s);
                    if (audio.current) audio.current.playbackRate = s;
                  }}
                  className={`rounded px-1.5 py-0.5 text-[11px] ${speed === s ? SPEED_ON : SPEED_OFF}`}
                >
                  {s}×
                </button>
              ))}
            </div>
          </div>
          {isManager && !simple && (
            <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px]" aria-label="Download this call">
              {/* Read first, then save: a link took a refused download off the app to a raw error page (review 2026-12-15). */}
              <button type="button"
                onClick={async () => {
                  setDownloadNote(null);
                  const note = await downloadFile(`/api/coach/remote/${encodeURIComponent(sessionId)}/download?kind=transcript`, "transcript.txt", "Couldn't download the transcript.");
                  if (note) setDownloadNote(note);
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-default px-2 py-1 text-muted hover:text-primary">
                <Download className="h-3.5 w-3.5" aria-hidden /> Download transcript
              </button>
              <button type="button"
                onClick={async () => {
                  setDownloadNote(null);
                  try {
                    const r = await fetch(`/api/coach/remote/${encodeURIComponent(sessionId)}/download?kind=audio&json=1`);
                    const j = (await r.json().catch(() => ({}))) as { url?: string; error?: string };
                    if (r.ok && j.url) window.location.href = j.url;
                    else setDownloadNote(j.error ?? "Couldn't download the audio.");
                  } catch {
                    setDownloadNote("Couldn't reach the server.");
                  }
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-default px-2 py-1 text-muted hover:text-primary">
                <Download className="h-3.5 w-3.5" aria-hidden /> Download audio
              </button>
              {downloadNote && <span role="alert" className="text-secondary">{downloadNote}</span>}
            </div>
          )}
          {!simple && (() => {
            const extras = (<>
            {clipStart === null ? (
              <button type="button" onClick={() => { setClipStart(at); setClipEnd(null); setSaveNote(null); }}
                className="inline-flex items-center gap-1 rounded-lg border border-default px-2 py-1 text-muted hover:text-primary">
                <Scissors className="h-3.5 w-3.5" aria-hidden /> Start a clip at {mmss(at * 1000)}
              </button>
            ) : clipEnd === null ? (
              <>
                <span className="text-secondary">Clip from {mmss(clipStart * 1000)}</span>
                <button type="button" disabled={at - clipStart < 1} onClick={() => setClipEnd(at)}
                  className="rounded-lg border border-default px-2 py-1 text-muted hover:text-primary disabled:opacity-50">
                  End clip at {mmss(at * 1000)}
                </button>
                <button type="button" onClick={() => setClipStart(null)} className="px-1 text-muted hover:text-primary">Cancel</button>
              </>
            ) : (
              <>
                <span className="text-secondary">Clip {mmss(clipStart * 1000)}–{mmss(clipEnd * 1000)}</span>
                {isManager && (confirmTrim ? (
                  <span className="inline-flex items-center gap-1">
                    <span className="text-secondary">Remove this section from playback, the transcript and the AI&apos;s reads?</span>
                    <button type="button" disabled={trimBusy || trimHeld}
                      onClick={() => void sendTrim({ kind: "trim", startMs: Math.round(clipStart * 1000), endMs: Math.round(clipEnd * 1000) }, TRIM_DONE)}
                      className="rounded-lg bg-ember-400 px-2 py-1 font-medium text-ink-950 disabled:opacity-50">
                      {trimBusy
                        ? "Trimming…"
                        : trimHold?.phase === "none" && trimHold.target.kind === "trim" && trimHold.target.startMs === Math.round(clipStart * 1000) && trimHold.target.endMs === Math.round(clipEnd * 1000)
                          ? "Trim it again anyway"
                          : "Trim it"}
                    </button>
                    <button type="button" onClick={() => setConfirmTrim(false)} className="px-1 text-muted hover:text-primary">Keep it</button>
                  </span>
                ) : (
                  <button type="button" onClick={() => setConfirmTrim(true)}
                    className="inline-flex items-center gap-1 rounded-lg border border-default px-2 py-1 text-muted hover:text-primary">
                    <EyeOff className="h-3.5 w-3.5" aria-hidden /> Trim this section
                  </button>
                ))}
                {isManager && (
                  <button type="button" disabled={clipDownloading}
                    onClick={async () => {
                      setDownloadNote(null);
                      setClipDownloading(true);
                      setDownloadNote(await downloadClip(sessionId, clipStart * 1000, clipEnd * 1000));
                      setClipDownloading(false);
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-default px-2 py-1 text-muted hover:text-primary disabled:opacity-50">
                    <Download className="h-3.5 w-3.5" aria-hidden /> {clipDownloading ? "Cutting…" : "Download clip"}
                  </button>
                )}
                <input value={clipTitle} onChange={(e) => setClipTitle(e.target.value)} maxLength={120} placeholder="Clip title"
                  aria-label="Clip title" className="min-w-0 flex-1 rounded border border-default bg-surface px-2 py-1 text-xs text-primary" />
                <button type="button" onClick={() => { setClipStart(null); setClipEnd(null); }} className="px-1 text-muted hover:text-primary">Cancel</button>
              </>
            )}
            {/* F12.6 / F9.16 (2026-11-25): which folder, an optional note, and a one-tap "Listen later". */}
            <input
              value={folder}
              onChange={(e) => setFolder(e.target.value)}
              // 0353: a path — "Objections / Pricing" — up to three levels of 60 characters each.
              maxLength={190}
              list="library-folders"
              placeholder="Folder (optional)"
              title="A folder, or a folder inside one: Objections / Pricing"
              aria-label="Folder"
              className="w-32 rounded border border-default bg-surface px-2 py-1 text-xs text-primary"
            />
            <datalist id="library-folders">{folderNames.map((n) => <option key={n} value={n} />)}</datalist>
            <input
              value={saveNoteText}
              onChange={(e) => setSaveNoteText(e.target.value)}
              maxLength={500}
              placeholder="Note (optional)"
              aria-label="Note"
              className="w-40 rounded border border-default bg-surface px-2 py-1 text-xs text-primary"
            />
            <button type="button" disabled={saving}
              onClick={async () => {
                // The note as sent: one typed while this was out stays in the box (sweep 2026-12-25).
                const sentNote = saveNoteText;
                setSaving(true);
                setSaveNote(null);
                setSaveNoteAlert(false);
                try {
                  const r = await fetch("/api/coach/remote/library", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ action: "add", scope: "mine", sessionId, folderName: "Listen later", note: sentNote.trim() || undefined }),
                  });
                  const j = (await r.json().catch(() => ({}))) as { error?: string; restored?: boolean; alreadySaved?: boolean };
                  setSaveNote(r.ok ? `${j.alreadySaved ? "Already in" : "Added to"} “Listen later” in your library.${j.restored ? " That folder was archived — it's back in your library now." : ""}` : j.error ?? "Couldn't save it.");
                  setSaveNoteAlert(!r.ok);
                  if (r.ok) setSaveNoteText((t) => (t === sentNote ? "" : t));
                } catch {
                  // "Listen later" keeps one copy of a call (the route reuses it), so trying again is harmless.
                  setSaveNote("Couldn't reach the server. Try again.");
                  setSaveNoteAlert(true);
                } finally {
                  setSaving(false);
                }
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-default px-2 py-1 text-muted hover:text-primary disabled:opacity-50">
              <BookmarkPlus className="h-3.5 w-3.5" aria-hidden /> Listen later
            </button>
            </>);
            const saves = (
            <div className="ml-auto flex gap-1">
              {(["mine", ...(isManager ? (["company"] as const) : [])] as const).map((scope) => (
                <button key={scope} type="button" disabled={saving || (clipIsHeld(scope) && !clipHeld?.read) || (clipStart !== null && (clipEnd === null || !clipTitle.trim()))}
                  onClick={async () => {
                    if (savingRef.current) return;
                    savingRef.current = true;
                    setSaving(true);
                    setSaveNote(null);
                    setSaveNoteAlert(false);
                    // What was sent, so only boxes still holding it are cleared: words typed while it saved stay.
                    const sentStart = clipStart, sentEnd = clipEnd, sentTitle = clipTitle.trim(), sentNote = saveNoteText.trim();
                    const clearSent = () => clearSentClip({ start: sentStart, end: sentEnd, title: sentTitle, note: sentNote });
                    try {
                      const clip = clipStart !== null && clipEnd !== null
                        ? { startMs: Math.round(clipStart * 1000), endMs: Math.round(clipEnd * 1000), title: clipTitle.trim() }
                        : undefined;
                      const r = await fetch("/api/coach/remote/library", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ action: "add", scope, sessionId, clip, folderName: folder.trim() || undefined, note: saveNoteText.trim() || undefined }),
                      }).catch(() => null);
                      const j = ((r ? await r.json().catch(() => null) : null) ?? {}) as { error?: string; needsApproval?: boolean; pitchId?: string | null; notRubric?: boolean; teamCantHear?: boolean; restored?: boolean };
                      if (!r || answerMayHaveLanded(r.status, j)) {
                        // No answer, or a gateway page with no sentence: the save may have landed. A clip is looked for in
                        // the library; found, it is said saved and the marks clear. Otherwise the clip, title, folder and
                        // note stay and the line says to check, never "try again" (a second clip would be a copy).
                        if (!clip || sentStart === null || sentEnd === null) { setSaveNoteAlert(true); setSaveNote(CALL_NO_ANSWER); return; }
                        await settleClip({ scope, start: sentStart, end: sentEnd, title: sentTitle, note: sentNote });
                        return;
                      }
                      if (!r.ok) { setSaveNote(j.error ?? "Couldn't save it."); setSaveNoteAlert(true); return; }
                      let msg = `Saved to ${folder.trim() ? `“${folder.trim()}” in ` : ""}${scope === "company" ? "the company library" : "your library"}.`;
                      if (j.restored) msg += " That folder was archived — it's back in the list now.";
                      if (j.teamCantHear) {
                        msg += " This call was coached without the rubric, so it can't be approved as a team example. Only the rep and their managers can hear it.";
                      } else if (j.needsApproval && j.pitchId) {
                        // One consent path: the existing team-example request (0260), which also rings the rep's bell.
                        const ask = await fetch("/api/coach/sales-session/pitch-recordings/share", {
                          method: "POST",
                          headers: { "Content-Type": "application/json" },
                          body: JSON.stringify({ pitchId: j.pitchId, kind: "requested" }),
                        }).catch(() => null);
                        msg += ask?.ok ? " The rep has been asked to approve it; peers hear it once they do." : " Peers will hear it once the rep approves it as a team example.";
                      } else if (j.needsApproval) {
                        msg += " Peers will hear it once the call is scored and the rep approves it.";
                      }
                      setSaveNote(msg);
                      clearSent();
                    } finally {
                      savingRef.current = false;
                      setSaving(false);
                    }
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-default px-2 py-1 text-muted hover:text-primary disabled:opacity-50">
                  <BookmarkPlus className="h-3.5 w-3.5" aria-hidden />
                  {clipStart !== null ? (clipIsHeld(scope) && clipHeld?.read ? "Save clip again anyway" : "Save clip") : "Save call"} to {scope === "company" ? "Company" : "Mine"}
                </button>
              ))}
            </div>
            );
            const row = "mt-2 flex flex-wrap items-center gap-2 text-[11px]";
            // Coaching (founder's Coaching mode edits, 2026-12-18): the clip, folder, note and "Listen later" controls are
            // crossed out — kept, collapsed. The 2026-12-20 PDF crosses out "Save call to Mine / Company" too ("Take these
            // out"), so they join the same closed row; nothing is removed.
            return coaching ? (
              <Collapsible label="Save, clip, folder and note" className="mt-2">
                <div className={row}>{extras}{saves}</div>
              </Collapsible>
            ) : (
              <div className={row}>{extras}{saves}</div>
            );
          })()}
          {saveNote && (
            <p className="mt-1 text-[11px] text-secondary" role={saveNoteAlert ? "alert" : "status"}>
              {saveNote}{" "}
              <Link href="/dashboard/remote-sales/library" className="text-brand hover:underline">Open the library</Link>
            </p>
          )}
          {clipHeld && clipIsHeld(clipHeld.scope) && (clipHeld.read ? (
            <p className="mt-1 text-[11px] text-amber-700 dark:text-amber-300" role="status">
              {clipHeldLine(true, clipHeld.scope === "company" ? "the company library" : "your library")}
            </p>
          ) : (
            <LoadFailedLine onRetry={() => settleClip(clipHeld)} className="mt-1 text-[11px] text-amber-700 dark:text-amber-300">
              {clipHeldLine(false, clipHeld.scope === "company" ? "the company library" : "your library")}
            </LoadFailedLine>
          ))}
          {trims.length > 0 && (
            <ul className="mt-2 space-y-1 text-[11px]" aria-label="Trimmed sections">
              {trims.map((t) => (
                <li key={t.id} className="flex items-center gap-2 text-secondary">
                  <EyeOff className="h-3.5 w-3.5 text-muted" aria-hidden />
                  <span>Trimmed {mmss(t.startMs)}–{mmss(t.endMs)}: skipped in playback, left out of the transcript and the AI&apos;s reads</span>
                  {isManager && !simple && (
                    <button type="button" disabled={trimBusy || trimHeld}
                      onClick={() => void sendTrim({ kind: "restore", trimId: t.id }, RESTORE_DONE)}
                      className="ml-auto inline-flex items-center gap-1 text-brand hover:underline disabled:opacity-50">
                      <Undo2 className="h-3.5 w-3.5" aria-hidden /> {trimHold?.phase === "none" && trimHold.target.kind === "restore" && trimHold.target.trimId === t.id ? "Restore again anyway" : "Restore"}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
          {trimNote && (
            <p className="mt-1 text-[11px] text-secondary" role="status">{trimNote}</p>
          )}
          {trimHold && !trimBusy && (trimHold.phase === "running" ? (
            <StillRunningLine onCheck={checkTrim} className="mt-1 text-[11px] text-amber-700 dark:text-amber-300">{trimHeldLine(trimHold)}</StillRunningLine>
          ) : trimHold.phase === "failed" ? (
            <LoadFailedLine onRetry={checkTrim} className="mt-1 text-[11px] text-amber-700 dark:text-amber-300">{trimHeldLine(trimHold)}</LoadFailedLine>
          ) : (
            <p role="status" className="mt-1 text-[11px] text-amber-700 dark:text-amber-300">{trimHeldLine(trimHold)}</p>
          ))}
        </div>
      ) : (
        <p className="text-xs text-muted">No recording is saved for this call, so there is nothing to play.</p>
      )}

      <div className="space-y-1.5" aria-label="Talk-time lanes">
        {sides.map((side) => (
          <div key={side} className="flex items-center gap-2">
            <button
              type="button"
              aria-pressed={only === side}
              onClick={() => setOnly(only === side ? null : side)}
              disabled={!wire.audioUrl}
              title={wire.audioUrl ? `Play only ${laneLabel(side)}` : undefined}
              className={`w-24 shrink-0 text-left text-xs ${only === side ? "font-semibold text-primary" : "text-muted hover:text-primary"}`}
            >
              {laneLabel(side)}
              {only === side ? " · only" : ""}
            </button>
            <div className="relative h-3.5 flex-1 overflow-hidden rounded bg-surface-raised">
              {lanes[side].map(([s, e]) => (
                <button
                  key={`${s}-${e}`}
                  type="button"
                  disabled={!wire.audioUrl}
                  onClick={() => seek(s / 1000)}
                  aria-label={`${laneLabel(side)} ${mmss(s)} to ${mmss(e)}`}
                  className={`absolute top-0 h-full ${LANE_FILL[side]} opacity-80 hover:opacity-100`}
                  style={{ left: `${(s / totalMs) * 100}%`, width: `${Math.max(0.4, ((e - s) / totalMs) * 100)}%` }}
                />
              ))}
              {wire.audioUrl && (
                <span aria-hidden className="absolute top-0 h-full w-0.5 bg-primary" style={{ left: `${Math.min(100, ((at * 1000) / totalMs) * 100)}%` }} />
              )}
            </div>
          </div>
        ))}
        {!simple && hits.length > 0 && (
          <div className="flex items-center gap-2">
            <span className="w-24 shrink-0 text-xs text-muted">Trackers</span>
            <div className="relative h-3.5 flex-1 rounded bg-surface-raised" role="group" aria-label="Tracker mentions on the timeline">
              {hits.map((h, i) => {
                const side = h.speaker === "rep" || h.speaker === "customer" ? h.speaker : "unknown";
                const label = `${h.name} at ${mmss(h.atMs)}, ${laneLabel(side)}: ${h.matched}`;
                return (
                  <button
                    key={`${h.atMs}-${i}`}
                    type="button"
                    disabled={!wire.audioUrl}
                    onClick={() => seek(h.atMs / 1000)}
                    aria-label={label}
                    title={label}
                    className={`absolute top-0 h-full w-1 -translate-x-1/2 rounded-sm ${LANE_FILL[side]} hover:scale-x-150`}
                    style={{ left: `${Math.min(100, (h.atMs / totalMs) * 100)}%` }}
                  />
                );
              })}
            </div>
          </div>
        )}
      </div>

      {!simple && <>
      {/* Coaching (2026-12-18): the stat tiles are crossed out in the founder's edits — kept, collapsed. */}
      <MaybeCollapsed collapsed={coaching} label="Call stats">
      <div className="grid grid-cols-3 gap-2">
        {tile("Talk ratio (time)", pct(stats.talkRatioTime), a ? pct(a.talkRatioTime) : null, undefined, normLine("talkRatioTime", pct))}
        {tile("Longest monologue", mmss(stats.longestRepMonologueMs), a?.longestRepMonologueMs != null ? mmss(a.longestRepMonologueMs) : null, undefined, normLine("longestRepMonologueMs", mmss))}
        {tile("Longest customer story", mmss(stats.longestCustomerStoryMs), a?.longestCustomerStoryMs != null ? mmss(a.longestCustomerStoryMs) : null, undefined, normLine("longestCustomerStoryMs", mmss))}
        {tile("Patience", sec(stats.patienceMs), a ? sec(a.patienceMs) : null, stats.patienceMs == null ? (own ? "You never answered right after the customer on this call." : "The rep never answered right after the customer on this call.") : undefined, normLine("patienceMs", sec))}
        {tile("Questions / hour", num(stats.repQuestionsPerHour), a ? num(a.repQuestionsPerHour) : null, undefined, normLine("repQuestionsPerHour", num))}
        {tile("Interactivity /10", num(stats.interactivity), a ? num(a.interactivity) : null, stats.interactivity == null ? "Only one side spoke." : undefined, normLine("interactivity", num))}
        {/* C-CI-64: the rep's median speaking tempo; a typical clear pace is about 110 to 150 words a minute. */}
        {tile("Talking speed (wpm)", stats.repWpm == null ? "—" : String(Math.round(stats.repWpm)), a?.repWpm != null ? String(Math.round(a.repWpm)) : null, stats.repWpm == null ? (own ? "Fewer than three of your lines had a pace that could be measured." : "Fewer than three of the rep's lines had a pace that could be measured.") : own ? "Your median speaking pace when you talk, in words per minute." : "The rep's median speaking pace when they talk, in words per minute.", normLine("repWpm", (x) => String(Math.round(x))))}
      </div>
      </MaybeCollapsed>
      {wire.lead && (
        <p className="rounded-lg border border-default bg-base p-2 text-xs text-secondary" title="Read from who asked more of the questions, who spoke more of the time, and who held the longest turn — two of the three decide.">
          <span className="font-medium text-primary">Who led: </span>{leadWords(wire.lead)}
        </p>
      )}
      {wire.questions && wire.questions.length > 0 && <QuestionList title="Questions asked by the rep" items={wire.questions} playable={!!wire.audioUrl} seek={seek} />}
      {wire.customerQuestions && wire.customerQuestions.length > 0 && <QuestionList title="Questions asked by the customer" items={wire.customerQuestions} playable={!!wire.audioUrl} seek={seek} />}
      {objections?.state === "read" && objections.items.length > 0 && (
        <details className="rounded-lg border border-default bg-base p-2 text-xs">
          <summary className="cursor-pointer text-secondary hover:text-primary">
            Objections on this call ({objections.items.length}, {objections.items.filter((o) => !o.handled).length} not handled)
          </summary>
          <ul className="mt-1 space-y-0.5">
            {objections.items.map((o, i) => {
              const body = (
                <>
                  <span className="mr-1.5 tabular-nums text-muted">{o.atMs == null ? "—" : mmss(o.atMs)}</span>
                  {o.label}
                  <span className={`ml-1.5 rounded-full px-1.5 text-[10px] ${o.handled ? "bg-emerald-500/10 text-emerald-600" : "bg-rose-500/10 text-rose-600"}`}>{o.handled ? "handled" : "not handled"}</span>
                </>
              );
              return (
                <li key={`${o.type}-${i}`}>
                  {wire.audioUrl && o.atMs != null ? (
                    <button type="button" onClick={() => seek(o.atMs! / 1000)} className="text-left text-secondary hover:text-primary" title="Play from here">{body}</button>
                  ) : (
                    <span className="text-secondary">{body}</span>
                  )}
                </li>
              );
            })}
          </ul>
          <p className="mt-1 text-[11px] text-muted">Read by the coach from the transcript; the Objections page shows them across calls.</p>
        </details>
      )}
      {wire.fillers && wire.fillers.total > 0 && (
        <details className="rounded-lg border border-default bg-base p-2 text-xs">
          <summary className="cursor-pointer text-secondary hover:text-primary">
            Filler words by the rep ({wire.fillers.total}{wire.fillers.perRepMinute != null ? ` · ${wire.fillers.perRepMinute} per minute of the rep's talk` : ""})
          </summary>
          <p className="mt-1 text-[11px] text-muted">Um, uh and erm as the transcript wrote them; speech-to-text may miss some.</p>
          <ul className="mt-1 space-y-0.5">
            {wire.fillers.moments.map((f, i) => (
              <li key={`${f.atMs}-${i}`}>
                <button type="button" onClick={() => seek(f.atMs / 1000)} className="text-left text-secondary hover:text-primary" title="Play from here">
                  <span className="mr-1.5 tabular-nums text-muted">{mmss(f.atMs)}</span>
                  {f.count > 1 ? <span className="mr-1 text-muted">×{f.count}</span> : null}
                  {f.text}
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
      <p className="text-[11px] text-muted">
        {wire.ownCall === false
          ? "Measured from this call only; the rep's averages are their own last 30 days, not a target."
          : "Measured from this call only; your averages are your own last 30 days, not a target."}
        {norms?.team || norms?.top ? " Team and top are your company's calls over the same 30 days — top is the people in the top quarter by call score — never anyone by name." : ""}
        {wire.estimated ? " Some lines' end times were estimated (until the next person spoke), so pauses count as talk." : ""}
        {wire.untimed ? ` ${wire.untimed} line${wire.untimed === 1 ? "" : "s"} had no time and are left out.` : ""}
      </p>
      </>}
    </section>
  );
}

/** A timed list of questions, each playable from where it was asked (F9.6; C-CI-26 for the customer's). */
function MaybeCollapsed({ collapsed, label, children }: { collapsed: boolean; label: string; children: ReactNode }) {
  return collapsed ? <Collapsible label={label}>{children}</Collapsible> : <>{children}</>;
}

function QuestionList({ title, items, playable, seek }: { title: string; items: Array<{ atMs: number; text: string }>; playable: boolean; seek: (s: number) => void }) {
  return (
    <details className="rounded-lg border border-default bg-base p-2 text-xs">
      <summary className="cursor-pointer text-secondary hover:text-primary">{title} ({items.length})</summary>
      <ul className="mt-1 space-y-0.5">
        {items.map((q, i) => (
          <li key={`${q.atMs}-${i}`}>
            {playable ? (
              <button type="button" onClick={() => seek(q.atMs / 1000)} className="text-left text-secondary hover:text-primary" title="Play from here">
                <span className="mr-1.5 tabular-nums text-muted">{mmss(q.atMs)}</span>
                {q.text}
              </button>
            ) : (
              // No recording (deleted, past retention, or erased): the questions still read, but nothing can play.
              <span className="text-secondary">
                <span className="mr-1.5 tabular-nums text-muted">{mmss(q.atMs)}</span>
                {q.text}
              </span>
            )}
          </li>
        ))}
      </ul>
      {!playable && <p className="mt-1 text-[11px] text-muted">This call has no recording, so these can&apos;t be played.</p>}
    </details>
  );
}
