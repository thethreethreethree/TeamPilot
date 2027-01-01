"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import {
  ArrowLeft,
  Loader2,
  CheckCircle2,
  Lightbulb,
  Target,
  Radio,
  AlertTriangle,
  ChevronRight,
  Repeat,
  FileText,
  Award,
  Sparkles,
  TrendingUp,
  Quote,
  ChevronDown,
} from "lucide-react";
import { DeckCard } from "@/components/sales-coach/ui/deck";
import { LoadingButton } from "@/components/sales-coach/ui/LoadingButton";
import { SessionRecordingUpload } from "@/components/sales-coach/SessionRecordingUpload";
import { BlankReadRecovery } from "@/components/sales-coach/BlankReadRecovery";
import { plainBrief } from "@/lib/coach/v5/briefText";
import { conversationDurationSeconds } from "@/lib/coach/conversationDuration";
import { afterPitchNeedsHeal } from "@/lib/coach/v5/afterPitchHeal";
import {
  AFTER_PITCH_STOPPED,
  diagnoseAfterPitchRead,
  explainAfterPitchError,
} from "@/lib/coach/v5/afterPitchDiagnosis";
import {
  detectCaptureGap,
  afterPitchNeedsAutoRecover,
} from "@/lib/coach/v5/captureGap";
import { LinkProgress } from "@/components/sales-coach/ui/NavigationProgress";
import { LearningHint } from "@/components/learning/LearningHint";
import { useExperienceMode } from "@/components/experience/ExperienceModeProvider";
import { useToast } from "@/components/ui/toast";
// §A13 — the moment/score shapes live once in summaryTypes (imported, not
// re-declared) so a new field like `sentiment` can't silently drift this page.
import type {
  SalesMoment as Moment,
  ScoreCategory,
} from "@/lib/coach/v5/summaryTypes";
// Outcome capture reuses the ONE definition + endpoint the session page uses
// (§A21 compose-don't-fork). In Standard the After-Pitch is the post-call screen,
// so the outcome — the consequence the coach measures against (§3.5) — is logged
// here, one tap, rather than lost when the dense session page is skipped.
import {
  OUTCOME_LABELS,
  OUTCOME_ORDER,
  type SalesOutcome,
} from "@/lib/coach/v5/outcomeLabels";
import { CONTEXT_LABEL, isRemoteContext, micHearsRepOnly, type SalesContext } from "@/lib/coach/sessionContext";
import { errorText } from "@/lib/http/errorText";
import { isSignedOut, namingSignedOut, SIGNED_OUT } from "@/lib/http/signedOut";
import { sendJson, UNSURE_TITLE, MAY_HAVE_GONE_THROUGH, answerMayHaveLanded } from "@/lib/http/fetchJson";
import { BUSY_RUN_NONE, BUSY_RUN_UNREAD, busyRunSentence, comesBackSentence, lostRunEndsAt, lostVerdict, markLost, stableKey, startLostRun, type LostRead, type LostRun } from "@/lib/http/lostAnswer";
import { keepRun, readHold, runOfHold } from "@/lib/http/heldRunStore";
import LoadFailedLine from "@/components/ui/LoadFailedLine";
import { composing } from "@/components/ui/useDialog";

/**
 * After Pitch Summary — the rep's private "between doors" debrief (AMD-006
 * L4 surface for the PDF spec, founder 2026-07-02).
 *
 * Mobile-first: a phone card the rep glances at on the doorstep before the
 * next door. Our mono-amber identity, NOT the PDF's blue/red — the breakdown
 * moment is BURNT AMBER (ember-800), accents are ember, positives emerald,
 * per docs/BRAND.md + tokens.ts ("no red").
 *
 * Privacy (A18): the scoreboard here is the rep's private self-assessment.
 * The API + RLS enforce that only the owning rep can load this; a manager gets
 * a 403 / null.
 *
 * Continuity (AMD-006 L3): the summary auto-generates on arrival (ready before
 * the next driveway) and "Start Next Door" opens the next session in one tap,
 * carrying the same context — the rep never dead-ends.
 */

type CueLoopEntry = {
  cueText: string;
  mode: "suggestion" | "guide_response";
  timestampLabel: string | null;
  determination: "followed" | "partial" | "ignored" | null;
  source: "rep_marked" | "inferred" | null;
  evidence: string | null;
};
type Strength = { point: string; example: string };
type Growth = { opportunity: string; nextStep: string };
type Summary = {
  hasSignal: boolean;
  narrative: {
    hasSignal: boolean;
    strengths: Strength[];
    growthAreas: Growth[];
    closing?: string;
  };
  moments: Moment[];
  scores: ScoreCategory[];
  cueLoop: CueLoopEntry[];
  focus: { focus: string; why: string } | null;
};
type Session = {
  id: string;
  context: SalesContext;
  clientLabel: string | null;
  audioDurationSeconds: number | null;
  // The saved-recording pointer (audit F3): the [id] GET already returns it (getSession → mapSession);
  // typing it here lets After-Pitch offer the one-tap re-transcribe when the audio saved but the transcript
  // didn't land — the exact STT-outage recovery scenario that produces this screen's empty state.
  audioAssetUrl: string | null;
  /** Set when the call's recording was deleted or erased (0610): it takes no recording again (supervisor round 68). */
  audioRemovedAt?: string | null;
  territory: string | null;
  approach: string | null;
  offer: string | null;
  startedAt?: string;
  endedAt?: string | null;
  outcome?: SalesOutcome | null;
  // Deal value (Layer-1 KPI, 0205) — only meaningful on a 'sold' outcome. Captured here in the Standard flow
  // (this screen replaces the session page), so Revenue / Avg-deal-size don't stay "building" for lack of the value.
  dealValue?: number | null;
};

/** Conversation length for the header ("2m 43s"). Prefers the recording's REAL audio length when the
 *  session was populated by an UPLOAD (audioDurationSeconds) over the session wall-clock — for an upload
 *  the started..ended span is just how long the session sat open, not the call, which showed "62m 47s" for
 *  a 4-minute clip (§3.5 measurement honesty). Live sessions have no audio length, so they fall back to the
 *  wall-clock, which is correct there. Null until a real duration is known — no fabricated number (§3.4). */
function durationLabel(
  audioSeconds?: number | null,
  start?: string,
  end?: string | null
): string | null {
  // Shared prefer-audio-else-wall-clock rule (audit F8); this surface shows exact m + s, so round the
  // (possibly fractional) wall-clock to whole seconds — audio lengths are already whole, so round is a no-op
  // there, preserving the prior behaviour exactly.
  const secs = conversationDurationSeconds(audioSeconds, start, end);
  if (secs === null) return null;
  const total = Math.round(secs);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return m > 0 ? `${m}m ${s}s` : `${s}s`;
}

/** Next-door label: increment a trailing number so "Door 17" → "Door 18",
 *  else reuse the label. Keeps the rep flowing without a form (AMD-006 L3). */
function nextDoorLabel(prev: string | null): string {
  if (!prev) return "Next door";
  const m = prev.match(/^(.*?)(\d+)\s*$/);
  if (m && m[2]) return `${m[1] ?? ""}${parseInt(m[2], 10) + 1}`;
  return prev;
}

/** The after-pitch route's maxDuration (src/app/api/coach/sales-session/[id]/after-pitch/route.ts). */
const AFTER_PITCH_MAX_S = 300;
/** A build whose answer was lost too soon for a read showing nothing to mean nothing was saved (review round 41). */
const STILL_BUILDING = {
  title: "Your review may still be building",
  detail: "The server has not answered yet, and building a review can take a few minutes. Tap Check again in a minute to look before building another, so it is not built twice.",
  checkFirst: true,
  running: true,
};
/**
 * A build the platform stopped (504/408): held until its run claim goes stale, and said so (review round 48), with when
 * building comes back (review round 49).
 */
const stoppedBuilding = (endsAt: number) => ({ ...AFTER_PITCH_STOPPED, detail: `${AFTER_PITCH_STOPPED.detail} ${comesBackSentence(endsAt)}`, checkFirst: true, running: true });
/**
 * A stopped build is kept in this tab per call (review round 49), so a reload inside its hold keeps building off and
 * starts no automatic build. Only a stopped run is kept: it saved nothing, so the review read on opening is the one a
 * new review is told apart from. A build that may still be going is not kept: its review shows when it lands.
 */
const BUILD_HOLD_SCOPE = "after-pitch-build";

export default function AfterPitchPage() {
  const params = useParams<{ id: string }>();
  const id = params.id;
  const router = useRouter();
  // Experience dial (0110). Standard = the founder's simplified debrief: scores +
  // your-read + cue loop + Start Next Door, and NOTHING that adds words without
  // adding a decision. Expert = today's full surface, untouched (founder 2026-07-15:
  // "Keep Expert mode exactly how it is. But simplify the Sales Coach on Standard").
  // The removed blocks (moments timeline, What-happened replay, the breakdown 3-up)
  // are the ones crossed out in the spec PDF — they are momentum cost, not learning.
  const { isStandard } = useExperienceMode();
  const [session, setSession] = useState<Session | null>(null);
  const [summary, setSummary] = useState<Summary | null>(null);
  // What is on screen, kept in step with every set so a build whose answer is lost can tell a review it made from the
  // one shown before the press, even in the auto-build that runs right after the first read (sweep 2026-12-25).
  const summaryRef = useRef<Summary | null>(null);
  const showSummary = useCallback((next: Summary | null) => {
    summaryRef.current = next;
    setSummary(next);
  }, []);
  // The rep sees their full summary (incl. private scores) + Start Next Door.
  // A manager sees the same growth substance with scores stripped, and no
  // Start Next Door (they aren't the one walking to the next door).
  const [isOwner, setIsOwner] = useState(true);
  // The neutral factual "what happened" replay — reuses the existing session
  // summary engine (A21: compose, don't fork a second summarizer).
  const [whatHappened, setWhatHappened] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const generatingRef = useRef(false);
  const [starting, setStarting] = useState(false);
  const startingRef = useRef(false);
  const [error, setError] = useState<string | null>(null);
  // Start Next Door's own line, shown next to its button (cross-exam round 29). It never takes over the summary panel,
  // whose "Try again" re-runs the summary, not the start. `maybe` = the door may have started: the button stays off
  // and the line links to the sessions list, so the same door is not counted twice.
  const [nextDoorError, setNextDoorError] = useState<{ text: string; maybe: boolean } | null>(null);
  const toast = useToast();
  // The EXACT cause of a generation failure (incl. a 504 timeout), rendered as a rep-facing explanation instead
  // of a raw "HTTP 504" (founder request 2026-08-14). Set only by generate(); kept separate from `error` (which
  // other flows like Start Next Door also use) so those keep their own messages.
  // checkFirst: a build whose answer was lost and whose review could not be read back. The button reads again
  // instead of building, so the same review is not built (and charged) twice (sweep 2026-12-25).
  const [genError, setGenError] = useState<{ title: string; detail: string; checkFirst?: boolean; running?: boolean } | null>(null);
  // The review on screen when the lost build was pressed: only a different one counts as made by that press.
  const lostBeforeRef = useRef<Summary | null>(null);
  // When the lost build was pressed and how its answer was lost: a read that shows nothing new before the route's
  // maxDuration has passed means the build may still be running, not that nothing was saved (review round 41).
  const lostRunRef = useRef<LostRun | null>(null);
  const [checkingBuilt, setCheckingBuilt] = useState(false);
  // A build already going for this call (review round 43): its sentence. Check again reads, and only a read after the
  // route's time showing nothing frees Try again; a second build pressed from here paid twice once the first was stored.
  const busyBuildRef = useRef<string | null>(null);
  // The stored review could not be read on open (review round 43): the automatic heal build waited for nothing and paid
  // for a review that may exist. Nothing is built until a read works; Try again only reads.
  const [apReadFailed, setApReadFailed] = useState(false);
  // That read was refused because the sign-in has ended (review round 45): the line says so, and offers Sign in, where
  // Try again alone could not work.
  const [apReadSignedOut, setApReadSignedOut] = useState(false);
  // Auto-generate fires at most ONCE per session id. Its only other guard is the load()
  // dependency array, which includes `isStandard` — a value ExperienceModeProvider mutates
  // AFTER mount (the server-rendered initialMode can default to "standard" then reconcile to
  // "expert" for an Expert rep). That flip re-runs load() while the first (slow LLM) generate()
  // is still in flight, so `existing` is still null and a SECOND generate() would fire — double
  // LLM cost + double DB write + a duplicate after_pitch_summary_generated event polluting the
  // KPI stream. Keying the guard on id (not a bare bool) lets a genuine session switch re-arm it.
  const autoGenAttemptedFor = useRef<string | null>(null);
  // Automatic post-call recovery for a one-sided (customer-missing) transcript (2026-08-14). Fires at most
  // ONCE per id on the client (this latch); the durable at-most-once is the server auto_recover_attempted_at
  // marker, since a reload re-mounts. Ordered BEFORE the auto-heal in load(): a customer-missing session must
  // re-transcribe cleanly (recovering the missing side) rather than waste an LLM heal on the one-sided
  // transcript that produced the blank read.
  const autoRecoverAttemptedFor = useRef<string | null>(null);
  // The automatic paid runs (auto-recover, the heal build, the re-transcribe of a saved recording) are decided by what
  // the FIRST read of this call found, once (review round 42). A later read (after an upload, or a mode reconcile) can
  // see a recording that was not there before; deciding again from it started a re-transcription or a re-diarization
  // nobody asked for. The re-transcribe is armed from that first read and disarmed when it fires, so a remount of the
  // upload card (the review build swaps it for a spinner and back) does not start it twice.
  const autoFactsFor = useRef<string | null>(null);
  const [autoRetranscribeArmed, setAutoRetranscribeArmed] = useState(false);
  const disarmAutoRetranscribe = useCallback(() => setAutoRetranscribeArmed(false), []);
  const [autoRecovering, setAutoRecovering] = useState(false);
  const [autoRecoverResolved, setAutoRecoverResolved] = useState(false);
  // The auto-recover terminal status, kept so the UI can be honest per outcome. In particular "still-one-sided"
  // (the audio genuinely holds ONE voice) must NOT show the re-transcribe card — re-transcribing reproduces the
  // same one-sided result (a false-promise loop). The API returns the distinct status precisely so we can say so.
  const [autoRecoverOutcome, setAutoRecoverOutcome] = useState<string | null>(null);
  // "What happened" is the longest block; collapsed by default so it doesn't
  // eat the viewport and bury the breakdown/scores below it (founder 2026-07-03).
  const [showWhatHappened, setShowWhatHappened] = useState(false);
  const [savingOutcome, setSavingOutcome] = useState<SalesOutcome | null>(null);
  // Skippable "how did it go?" intercept shown when the rep taps Start Next Door with no outcome logged yet.
  const [outcomePromptOpen, setOutcomePromptOpen] = useState(false);
  // Spec 1b: name the session AFTER recording, once the rep knows what it was.
  const [renaming, setRenaming] = useState(false);
  // The first Escape after an edit keeps the typed name; a second one cancels.
  const [renameEscHeld, setRenameEscHeld] = useState(false);
  const [labelDraft, setLabelDraft] = useState("");

  // After a write whose answer was lost, read the call again so what is shown is the server's, not a guess.
  const rereadSession = useCallback(async () => {
    try {
      const r = await fetch(`/api/coach/sales-session/${id}`);
      const fresh = r.ok ? ((await r.json().catch(() => null)) as { session?: Session } | null)?.session : undefined;
      if (fresh) setSession(fresh);
    } catch {
      // The notice already says the change may or may not have landed; the screen keeps what it had.
    }
  }, [id]);
  const keepOrReread = useCallback(
    (fresh: Session | undefined) => {
      if (fresh) setSession(fresh);
      else void rereadSession();
    },
    [rereadSession]
  );

  const saveRename = useCallback(async () => {
    const label = labelDraft.trim();
    setRenaming(false);
    if (!label) return;
    const res = await sendJson(`/api/coach/sales-session/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ clientLabel: label }),
    });
    // A refused rename used to keep the old name with no word (review 2026-12-15).
    // A 200 cut off on the way back has no call in it: keep the one on screen and read it again, rather than blank the
    // header and "Next door" until a reload (supervisor round 28).
    if (res.ok) keepOrReread((res.j as { session?: Session } | null)?.session);
    else if (res.unknown) {
      // No answer: the new name may have been saved, so "keeps its old name" would be untrue.
      toast.error(UNSURE_TITLE, MAY_HAVE_GONE_THROUGH);
      void rereadSession();
    } else toast.error("The new name wasn't saved", res.j.error ?? "The call keeps its old name. Try again.");
  }, [id, labelDraft, toast, rereadSession, keepOrReread]);

  // Log the call's result. Append-only, same endpoint the session page uses:
  // re-selecting records a correction, never erases the earlier read. This is the
  // consequence the coach grades itself against (§3.5), so in the Standard flow —
  // where this screen replaces the session page — it must be capturable right here.
  // useRef latch — same append-only double-write class as the session page's recordOutcome (build xl). /outcome
  // appends an immutable coach.session_outcome_recorded event per call; setSavingOutcome (useState) only disables
  // the button on the next render, so a fast double-click would append two identical events. Checked+set before
  // the first await, released in finally (a deliberate later re-record still works).
  const outcomeSubmitRef = useRef(false);
  const recordOutcome = useCallback(
    async (outcome: SalesOutcome, dealValue?: number | null) => {
      if (outcomeSubmitRef.current) return;
      outcomeSubmitRef.current = true;
      setSavingOutcome(outcome);
      try {
        const res = await sendJson(`/api/coach/sales-session/${id}/outcome`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          // Send dealValue only when provided (omit = leave unchanged) — mirrors the session page's chokepoint.
          body: JSON.stringify({ outcome, ...(dealValue !== undefined ? { dealValue } : {}) }),
        });
        // A refused result used to look saved for a moment and then simply not be there (review 2026-12-15).
        // sendJson names a signed-out answer as namingSignedOut did. No answer at all: the result may have been
        // recorded (the log is append-only), so "wasn't saved" would be untrue; read the call again instead.
        if (res.ok) keepOrReread((res.j as { session?: Session } | null)?.session);
        else if (res.unknown) {
          toast.error(UNSURE_TITLE, MAY_HAVE_GONE_THROUGH);
          void rereadSession();
        } else toast.error("The result wasn't saved", (res.j as { error?: string }).error ?? "Try again.");
      } catch {
        toast.error("The result wasn't saved", "Couldn't reach the server. Try again.");
      } finally {
        setSavingOutcome(null);
        outcomeSubmitRef.current = false;
      }
    },
    [id, toast, rereadSession, keepOrReread]
  );
  // Deal value — only meaningful on a 'sold' outcome (Layer-1 KPI, 0205). Optional; routes through recordOutcome
  // (the append-only chokepoint), mirroring the session page so both surfaces validate + save the value identically.
  const [dealDraft, setDealDraft] = useState("");
  const [savingDeal, setSavingDeal] = useState(false);
  const saveDealValue = useCallback(async () => {
    const trimmed = dealDraft.trim();
    const parsed = trimmed === "" ? null : Number(trimmed);
    if (parsed !== null && (!Number.isFinite(parsed) || parsed < 0)) return; // keep it simple: ignore an invalid entry
    setSavingDeal(true);
    await recordOutcome("sold", parsed);
    setSavingDeal(false);
  }, [dealDraft, recordOutcome]);

  // Returns the freshly-built summary so a caller can decide what to do next (e.g. route a first-visit
  // customer-missing read into auto-recover — 2026-08-14 finding ②). Null on latch-skip / error / 403.
  // After a build whose answer was lost: read the saved review. "new" = a review that differs from the one on screen
  // before the press is saved, so it is shown; "none" = the read worked and shows nothing new (sweep 2026-12-25).
  const readBuilt = useCallback(async (before: Summary | null): Promise<LostRead> => {
    try {
      const r = await fetch(`/api/coach/sales-session/${id}/after-pitch`);
      if (!r.ok) return "failed";
      const d = (await r.json()) as { summary?: Summary | null; isOwner?: boolean };
      const got = d.summary ?? null;
      // Key-sorted (review round 41): the saved review comes back from jsonb with its keys reordered.
      if (got && stableKey(got) !== stableKey(before)) {
        showSummary(got);
        setIsOwner(d.isOwner ?? true);
        return "new";
      }
      return "none";
    } catch {
      return "failed";
    }
  }, [id, showSummary]);
  const settleLostBuild = useCallback(async (
    before: Summary | null,
    ifNone: { title: string; detail: string },
    status: number | null,
  ): Promise<Summary | null> => {
    lostBeforeRef.current = before;
    // A 504/408 is held until the build's run claim goes stale: markLost lengthens its window (review round 48).
    if (lostRunRef.current) lostRunRef.current = markLost(lostRunRef.current, status);
    const seen = lostVerdict(await readBuilt(before), lostRunRef.current);
    // unsaved-result: none (the After Pitch review is stored and read back on load)
    keepRun(BUILD_HOLD_SCOPE, id, seen !== "new" && seen !== "none" && lostRunRef.current?.timedOut ? lostRunRef.current : null);
    if (seen === "new") return summaryRef.current;
    if (seen === "none") {
      setGenError(ifNone);
      return null;
    }
    // Only a build of this press lands here, and generate clears any earlier busy answer first, so these are the lost
    // build's own words: an earlier press's busy sentence would describe a run this press did not wait on (review round 45).
    setGenError(seen === "running" ? (lostRunRef.current?.timedOut ? stoppedBuilding(lostRunEndsAt(lostRunRef.current)) : STILL_BUILDING) : {
      title: "Your review may have been built",
      detail: "The answer was lost, and the review could not be read just now. Tap Check again to look before building another, so it is not built twice.",
      checkFirst: true,
    });
    return null;
  }, [id, readBuilt]);
  const checkBuilt = useCallback(async () => {
    if (generatingRef.current) return;
    generatingRef.current = true;
    setGenerating(true);
    setCheckingBuilt(true);
    try {
      const seen = lostVerdict(await readBuilt(lostBeforeRef.current), lostRunRef.current);
      const busy = busyBuildRef.current;
      if (seen === "new" || seen === "none") {
        busyBuildRef.current = null;
        keepRun(BUILD_HOLD_SCOPE, id, null);
      }
      if (seen === "new") setGenError(null);
      else if (seen === "none") setGenError(busy ? { title: BUSY_RUN_NONE, detail: "" } : { title: "No new review was saved", detail: "Your recording is safe. Tap Try again to build the review." });
      else if (busy) setGenError(seen === "running" ? { title: busy, detail: "Nothing new yet.", checkFirst: true, running: true } : { title: BUSY_RUN_UNREAD, detail: "It still did not load.", checkFirst: true });
      else if (seen === "running") {
        const held = lostRunRef.current?.timedOut ? stoppedBuilding(lostRunEndsAt(lostRunRef.current)) : STILL_BUILDING;
        setGenError({ ...held, detail: `${held.detail} Nothing new yet.` });
      }
      else setGenError({
        title: "Your review may have been built",
        detail: "It still could not be read. Check again in a moment before building another, so it is not built twice.",
        checkFirst: true,
      });
    } finally {
      generatingRef.current = false;
      setGenerating(false);
      setCheckingBuilt(false);
    }
  }, [id, readBuilt]);

  const generate = useCallback(async (): Promise<Summary | null> => {
    // Synchronous latch: /after-pitch runs the LLM and appends a
    // coach.after_pitch_summary_generated event with no already-generated
    // guard, so a double-fire (manual click racing the auto-gen effect, or a
    // double-click) wastes an LLM call and duplicates the event.
    if (generatingRef.current) return null;
    generatingRef.current = true;
    setGenerating(true);
    setError(null);
    setGenError(null);
    busyBuildRef.current = null;
    const before = summaryRef.current;
    lostRunRef.current = startLostRun(AFTER_PITCH_MAX_S);
    // The status the answer came with, so a body cut off after a 2xx (the build finished) is told from no answer at all.
    let status: number | null = null;
    try {
      const res = await fetch(`/api/coach/sales-session/${id}/after-pitch`, {
        method: "POST",
      });
      status = res.status;
      if (!res.ok) {
        // A gateway page or a timeout says nothing about whether the review was built and saved: read it before
        // offering a second, paid build (sweep 2026-12-25).
        const body: unknown = await res.clone().json().catch(() => ({}));
        if (answerMayHaveLanded(res.status, body)) return await settleLostBuild(before, explainAfterPitchError(res.status), res.status);
        // A build already going (review round 43): its sentence, held behind a Check again that reads the stored review,
        // since Try again here built a second review once the first was stored.
        const busy = busyRunSentence(res.status, body);
        if (busy) {
          busyBuildRef.current = busy;
          lostBeforeRef.current = before;
          setGenError({ title: busy, detail: "", checkFirst: true, running: true });
          return null;
        }
        // Name the EXACT cause (a 504 timeout, an STT hiccup, a private read, a build that could not start in its own
        // words, …) instead of a raw HTTP code.
        const said = (body as { error?: unknown } | null)?.error;
        setGenError(explainAfterPitchError(res.status, typeof said === "string" ? said : null));
        return null;
      }
      const d = await res.json();
      showSummary(d.summary);
      setIsOwner(d.isOwner ?? true);
      return (d.summary ?? null) as Summary | null;
    } catch (e) {
      // Network drop / fetch abort / an answer cut off — no HTTP status. The review may have been built: read it
      // first (sweep 2026-12-25). If the read shows nothing new, explainAfterPitchError picks a timeout message when
      // the failure text says so, else a friendly generic hiccup.
      return await settleLostBuild(before, explainAfterPitchError(null, e instanceof Error ? e.message : String(e)), status);
    } finally {
      generatingRef.current = false;
      setGenerating(false);
    }
  }, [id, showSummary, settleLostBuild]);

  // Automatic recovery of a one-sided (customer-missing) transcript: re-diarize the saved audio server-side,
  // auto-assign the agent, replace the broken transcript, then rebuild + display the read. On any non-recovered
  // outcome (couldn't decide, still one-sided, already attempted, failed) fall back to the manual one-tap card.
  const autoRecover = useCallback(async () => {
    setAutoRecovering(true);
    try {
      const res = await fetch(`/api/coach/sales-session/${id}/auto-recover`, {
        method: "POST",
      });
      const d = (namingSignedOut(res.status, await res.json().catch(() => ({})))) as { status?: string };
      if (res.ok && d.status === "recovered") {
        // The corrected two-sided transcript is saved (the server after() regenerates the other artifacts);
        // rebuild + display the After-Pitch read from it. Mirrors the manual recovery's onRecovered.
        await generate();
      } else if (d.status === "canonical") {
        // The transcript is ALREADY two-sided — a prior recovery succeeded, but this session's STORED After-Pitch
        // is still the OLD blank customer-missing read (the post-recovery client generate() was lost: the rep
        // navigated away or dropped network in that window). Regenerate from the now-canonical transcript so the
        // reload HEALS the stale blank instead of showing it forever (2026-08-14 finding ⑥). This fires at most
        // once — the regenerated read is two-sided, so the next visit no longer detects a capture gap.
        await generate();
        setAutoRecoverResolved(true);
      } else {
        // Non-recovered terminal. Record WHICH one so the card can be honest — still-one-sided renders a
        // terminal message instead of a re-transcribe card that would only reproduce the one-sided result.
        setAutoRecoverOutcome(d.status ?? "failed");
        setAutoRecoverResolved(true);
      }
    } catch {
      setAutoRecoverOutcome("failed");
      setAutoRecoverResolved(true);
    } finally {
      setAutoRecovering(false);
    }
  }, [id, generate]);

  const load = useCallback(async () => {
    try {
      const [sRes, apRes, sumRes] = await Promise.all([
        fetch(`/api/coach/sales-session/${id}`).catch(() => null),
        fetch(`/api/coach/sales-session/${id}/after-pitch`).catch(() => null),
        // "What happened" is only rendered on the EXPERT branch; Standard never
        // shows it, so don't pay for the round-trip there (audit cycle 1, AMD-006
        // L1 — don't do work the surface won't use).
        isStandard
          ? Promise.resolve(null)
          : fetch(`/api/coach/sales-session/${id}/summarize`).catch(() => null),
      ]);
      // A failed read of the stored review is not "none stored" (review round 43): it used to start the heal build, a paid
      // run over a review that may exist. The first look is spent only on a read that worked.
      const apOk = !!(apRes && apRes.ok);
      let hasSavedRecording = false;
      let isVideoSession = false;
      // Whether the call itself was read (review round 44): without it, whether a recording is saved and whether
      // the mic hears one side are unknown, so this read cannot be the one that decides the automatic paid runs.
      let sessionRead = false;
      if (sRes && sRes.ok) {
        const s = (await sRes.json().catch(() => null))?.session;
        if (s) {
          setSession(s);
          sessionRead = true;
          hasSavedRecording = !!s.audioAssetUrl;
          // A video session's mic is agent-only by design (the prospect is on the far end), so its transcript is
          // EXPECTED one-sided and its audio holds one voice — auto-recover would just burn a guaranteed-to-decline
          // diarization. Skip it. (Audit 2026-08-14 finding ⑤.)
          // A phone call's mic is agent-only too (sessionContext.micHearsRepOnly), so the same reasoning holds.
          isVideoSession = micHearsRepOnly(s.context);
        }
      }
      if (sumRes && sumRes.ok)
        { const sum = (await sumRes.json()).summary; setWhatHappened(typeof sum === "string" && sum.trim() ? plainBrief(sum) : null); }
      let existing: Summary | null = null;
      if (!apOk || !apRes) {
        // The review on screen (a reload after a mode switch) stays; nothing is built from a read that failed.
        setApReadSignedOut(!!apRes && isSignedOut(apRes.status, await apRes.json().catch(() => null)));
        if (!summaryRef.current) setApReadFailed(true);
        setLoading(false);
        return;
      }
      try {
        const d = await apRes.json();
        existing = d.summary;
        setIsOwner(d.isOwner ?? true);
      } catch {
        // An answer cut off is a failed read too: the first look is not spent on it.
        setApReadSignedOut(false);
        if (!summaryRef.current) setApReadFailed(true);
        setLoading(false);
        return;
      }
      // Only the first read of this call may start an automatic paid run (see autoFactsFor), and only one where the call
      // and its stored review were both read: a first look spent on a failed read left a later read that does see a
      // recoverable one-sided transcript unable to recover it (review round 44).
      const firstLook = sessionRead && autoFactsFor.current !== id;
      if (firstLook) {
        autoFactsFor.current = id;
        setAutoRetranscribeArmed(hasSavedRecording);
      }
      setApReadFailed(false);
      showSummary(existing);
      setLoading(false);
      // A stopped build kept from before a reload (review round 49): held again with Check again, and no automatic build
      // or re-transcribe on this look, since the server still holds that run's claim.
      const kept = lostRunRef.current ? null : readHold(BUILD_HOLD_SCOPE, id);
      if (kept?.stopped) {
        lostBeforeRef.current = existing;
        lostRunRef.current = runOfHold(kept);
        setGenError(stoppedBuilding(kept.endsAt));
        return;
      }
      // Auto-generate on arrival if none stored yet — "ready before the next
      // driveway" (AMD-006 L3). Cheap no-op if the transcript is too thin
      // (assembler returns hasSignal:false). Guarded to fire ONCE per id so a
      // post-mount mode reconcile can't trigger a duplicate LLM generation.
      //
      // Auto-HEAL (2026-08-06): ALSO regenerate when the stored summary has NO signal (!hasSignal). Past
      // sessions whose "Your read" came back blank during the 2026-07-30→08-06 reasoning-starvation outage
      // cached an EMPTY narrative; now that the token budget is fixed, re-generating on next view fills in the
      // real read instead of showing a permanent blank. Self-limiting: once a real narrative is stored
      // (hasSignal:true) this no longer fires, so a healthy session regenerates at most once.
      //
      // Auto-HEAL, part 2 (2026-08-13, audit e828f0e9+1): the composite `hasSignal` above is
      // `narrative.hasSignal || moments || scores || cueLoop` (afterPitch.ts). The scores are DETERMINISTIC —
      // computeQuestionRate returns a category for ANY session with agent turns — so a session with a BLANK
      // read but present scores stored `hasSignal:true` and this heal NEVER re-fired: the read stayed
      // permanently blank while the composite claimed signal (INV22 "error dressed as no-data", surviving at
      // the UI). We now ALSO heal when the NARRATIVE specifically came back blank. This is targeted, not
      // wasteful: scores-present ⟺ agent-turns-present, and a call with real agent turns that produced NO
      // narrative can only be a starved/errored read (the genuine-thin, no-agent-turns case has no scores →
      // composite false → the first clause already handles it). Bounded once-per-mount by the ref below.
      //
      // Auto-RECOVER takes precedence over the heal (2026-08-14). The customer-missing capture gap (talk_ratio
      // caveat present, agent turns scored) ALSO satisfies afterPitchNeedsHeal (scores>0 && blank narrative) —
      // but a heal just re-runs the LLM on the SAME one-sided transcript and stays blank. Re-transcribing first
      // recovers the missing customer side, so the rebuilt read has both sides. Only when auto-recover does not
      // apply (no capture gap / no saved audio) do we fall through to the LLM heal.
      if (
        firstLook &&
        !isVideoSession &&
        afterPitchNeedsAutoRecover(existing, hasSavedRecording) &&
        autoRecoverAttemptedFor.current !== id
      ) {
        autoRecoverAttemptedFor.current = id;
        void autoRecover();
      } else if (
        firstLook &&
        afterPitchNeedsHeal(existing) &&
        autoGenAttemptedFor.current !== id &&
        // Share the auto-recover latch: on a mode-reconcile re-run of load(), auto-recover's `if` is skipped
        // (its latch is set) and we must NOT then fall into a heal that re-runs the LLM on the same one-sided
        // transcript (double cost + duplicate KPI event). (Audit 2026-08-14 finding ②.)
        autoRecoverAttemptedFor.current !== id
      ) {
        autoGenAttemptedFor.current = id;
        // FIRST-VISIT recovery (2026-08-14 hole-hunt): on a customer-missing session's first view `existing` is
        // null, so afterPitchNeedsAutoRecover(existing,…) above was false and only a BLANK read was generated —
        // Standard reps, who get no mode-reconcile re-render to re-run load(), were then stranded on it (the
        // exact incident + user this recovery exists for). Generate first, then if the FRESH summary is the
        // recoverable customer-missing gap, engage auto-recover from it — no second mount required.
        const fresh = await generate();
        if (
          !isVideoSession &&
          afterPitchNeedsAutoRecover(fresh, hasSavedRecording) &&
          autoRecoverAttemptedFor.current !== id
        ) {
          autoRecoverAttemptedFor.current = id;
          void autoRecover();
        }
      }
    } catch {
      setLoading(false);
    }
  }, [id, generate, autoRecover, isStandard, showSummary]);

  // Reset per-session view state when the id changes, so one rep's private scoreboard/summary
  // can't flash into another session's view. Latent today (After-Pitch is only reached by a fresh
  // mount from the session page, never after-pitch→after-pitch), floored now so a future
  // sessions-list "→ After-Pitch" deep link can't surface the bleed. Keyed on [id] only, so a
  // same-id mode reconcile does NOT re-flash the loading spinner.
  useEffect(() => {
    setLoading(true);
    showSummary(null);
    setApReadFailed(false);
    setWhatHappened(null);
    setError(null);
    setAutoRecoverResolved(false);
    setAutoRecoverOutcome(null);
  }, [id, showSummary]);

  useEffect(() => {
    void load();
  }, [load]);

  // The move-on moment. Intercept it to lift outcome-capture adoption (founder 2026-08-29): reps skip the
  // optional "How did it go?" below the fold, so ~90% of sessions carry no outcome and Layer-1 KPIs (conversion,
  // close, revenue) starve at "building". If the outcome isn't logged yet, ask ONCE here — right where the rep is
  // about to leave — and it is SKIPPABLE: a required field produces a rushed rep tapping whatever clears the
  // screen, and §3.5 forbids nudging toward a fast/flattering answer. Answered or skipped, we then proceed.
  const startNextDoor = async () => {
    if (!session || startingRef.current) return;
    if (session.outcome == null && !outcomePromptOpen) {
      setOutcomePromptOpen(true);
      return;
    }
    await proceedToNextDoor();
  };

  const proceedToNextDoor = async () => {
    // Synchronous latch: the button is disabled only on `!session`, not while
    // the create POST is in flight, so a second click during the round-trip
    // would create a duplicate "next door" session.
    if (!session || startingRef.current) return;
    startingRef.current = true;
    setOutcomePromptOpen(false);
    setStarting(true);
    setNextDoorError(null);
    try {
      const res = await sendJson("/api/coach/sales-session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          context: session.context,
          clientLabel: nextDoorLabel(session.clientLabel),
          territory: session.territory || undefined,
          approach: session.approach || undefined,
          offer: session.offer || undefined,
        }),
      });
      // No answer: the next door may have started; starting again would count a second door (2026-12-24 sweep).
      if (res.unknown) {
        setNextDoorError({ text: "The server did not answer, so the session may have started. Check your sessions before starting another, so the same door is not counted twice.", maybe: true });
        setStarting(false);
        return;
      }
      if (!res.ok) throw new Error((res.j as { error?: string }).error ?? "Couldn't start the next door.");
      // An answer cut off on the way back is still a started door: say so, never a raw "cannot read 'id'" error, and
      // never invite a second door (supervisor round 28; the home start does the same, A21).
      const nextId = (res.j as { session?: { id?: unknown } } | null)?.session?.id;
      if (typeof nextId !== "string" || !nextId) {
        setNextDoorError({ text: "The next door started, but the answer was cut off. Check your sessions to open it, rather than starting another.", maybe: true });
        setStarting(false);
        return;
      }
      router.push(`/dashboard/sales-coach/${nextId}`);
    } catch (e) {
      setNextDoorError({ text: errorText(e), maybe: false });
      startingRef.current = false;
      setStarting(false);
    }
    // On success we router.push away and unmount, so the latch stays set.
  };

  const ctxLabel = session ? CONTEXT_LABEL[session.context] ?? "In-person" : "";
  const dur = durationLabel(
    session?.audioDurationSeconds,
    session?.startedAt,
    session?.endedAt
  );
  // Standard sessions are created as "New session" (placeholder) — treat that
  // (or an empty label) as UNNAMED so we prompt the rep to name the pitch
  // prominently, not with a tiny "rename" link (founder 2026-07-26, image 5).
  const unnamed = !session?.clientLabel || session.clientLabel === "New session";

  return (
    // flex-1 + overflow-y-auto: the shell's <main> is overflow-hidden, so this
    // page MUST own its scroll region or content past one screen is clipped and
    // unscrollable (the "can't scroll down" bug). min-h-screen did not — and
    // this matches every sibling Sales Coach page's scroll idiom (A21).
    <div className="flex-1 overflow-y-auto bg-base">
      <div className="mx-auto w-full max-w-md px-4 py-6 space-y-5">
        {/* Header */}
        <div className="space-y-2">
          {/* Back-link (founder 2026-08-12, opt-a). In STANDARD the session detail page redirects ended
              sessions straight back HERE, so a link to [id] just loops — send the rep to the Sessions list
              instead (a real "back", role-aware: the tab shows the rep's history or the manager's team roster),
              mirroring the [id]-page "Back to sessions" fix (19d4f356). In EXPERT [id] doesn't redirect, so
              "Back to session" correctly returns to the full detail they came from. */}
          <Link
            href={isStandard ? "/dashboard/sales-coach/sessions" : `/dashboard/sales-coach/${id}`}
            className="inline-flex items-center gap-1.5 text-xs text-secondary hover:text-primary"
          >
            <LinkProgress />
            <ArrowLeft className="w-3.5 h-3.5" aria-hidden />
            {isStandard ? "Back to sessions" : "Back to session"}
          </Link>
          <div className="text-center pt-1">
            <div className="flex items-center justify-center gap-2">
              <h1 className="text-lg font-bold text-primary">
                After Pitch Summary
              </h1>
              <Award className="w-5 h-5 text-brand shrink-0" aria-hidden />
            </div>
            {session && !renaming && (
              <div className="mt-1 space-y-1.5">
                <p className="text-[11px] text-brand">
                  {unnamed ? ctxLabel : session.clientLabel}
                  {/* Only call it a "conversation" when one was actually CAPTURED — real audio (an upload) or a
                      transcript with signal. Otherwise `dur` is just the session's idle wall-clock open-time, and
                      labelling that "Xm Ys conversation" contradicts the "No conversation was captured" body below
                      (§3.4 — don't claim a conversation that wasn't captured). Founder screenshot 2026-08-13. */}
                  {dur && (session.audioDurationSeconds || summary?.hasSignal)
                    ? ` · ${dur} conversation`
                    : unnamed
                      ? ""
                      : ` · ${ctxLabel}`}
                </p>
                {/* Spec 1b + founder image 5: name the pitch here, once the rep
                    knows what the call was. When still UNNAMED, this is a
                    prominent labelled button (not a tiny "rename" link) so the rep
                    knows they need to name it. Once named, it's the quiet rename. */}
                {isStandard && isOwner &&
                  (unnamed ? (
                    <button
                      type="button"
                      onClick={() => {
                        setLabelDraft("");
                        setRenameEscHeld(false);
                        setRenaming(true);
                      }}
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#09090B] bg-gradient-to-br from-ember-300 via-ember-400 to-ember-500 px-3 py-1.5 rounded-lg hover:shadow-[0_0_20px_-6px_rgba(250,204,21,0.6)] transition-shadow"
                    >
                      <FileText className="w-3.5 h-3.5" aria-hidden />
                      Name this pitch
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setLabelDraft(session.clientLabel ?? "");
                        setRenameEscHeld(false);
                        setRenaming(true);
                      }}
                      className="text-[11px] text-muted underline decoration-dotted hover:text-primary"
                    >
                      rename
                    </button>
                  ))}
              </div>
            )}
            {session && renaming && (
              <div className="mt-1 flex flex-wrap items-center justify-center gap-1.5">
                <input aria-label="Name this call"
                  autoFocus
                  value={labelDraft}
                  onChange={(e) => { setLabelDraft(e.target.value); setRenameEscHeld(false); }}
                  onKeyDown={(e) => {
                    if (composing(e.nativeEvent)) return;
                    if (e.key === "Enter") void saveRename();
                    if (e.key === "Escape") {
                      if (e.repeat) return;
                      const changed = labelDraft.trim() !== (session.clientLabel ?? "").trim();
                      if (changed && !renameEscHeld) { setRenameEscHeld(true); return; }
                      setRenameEscHeld(false);
                      setRenaming(false);
                    }
                  }}
                  placeholder="Name this call (e.g. angry customer)"
                  className="text-[11px] bg-surface border border-default rounded-md px-2 py-1 text-primary placeholder:text-muted focus:outline-none focus:border-strong"
                />
                <button
                  type="button"
                  onClick={() => void saveRename()}
                  className="text-[11px] font-semibold text-[#09090B] bg-brand px-2 py-1 rounded-md"
                >
                  Save
                </button>
                {renameEscHeld && (
                  <p role="status" className="basis-full text-[10px] text-muted">
                    Not saved yet: press Save to keep it, or Escape again to cancel it.
                  </p>
                )}
              </div>
            )}
          </div>
        </div>

        {loading || generating ? (
          <div className="flex flex-col items-center gap-2 py-16 text-muted">
            <Loader2 className="w-5 h-5 animate-spin" aria-hidden />
            <p className="text-xs">
              {checkingBuilt ? "Checking for your review…" : generating ? "Building your summary…" : "Loading…"}
            </p>
          </div>
        ) : apReadFailed && !summary ? (
          <LoadFailedLine onRetry={load} className="justify-center py-10 text-xs text-amber-700 dark:text-amber-300">
            {apReadSignedOut ? `Couldn't load your review. ${SIGNED_OUT}` : "Couldn't load your review, so building one waits until it loads."}
          </LoadFailedLine>
        ) : genError ? (
          /* The EXACT cause of a generation failure — a 504 timeout, an STT hiccup, a private read — in plain
             language, so the rep knows WHAT went wrong and that their recording is safe (founder 2026-08-14). */
          <div role={genError.running ? "status" : "alert"} className="rounded-xl border border-ember-500/40 bg-ember-500/[0.06] p-4 text-center space-y-2">
            <p className="text-xs text-primary font-medium">{genError.title}</p>
            {genError.detail && (
              <p className="text-[11px] text-muted leading-relaxed">{genError.detail}</p>
            )}
            <button
              type="button"
              onClick={() => {
                if (genError.checkFirst) {
                  void checkBuilt();
                  return;
                }
                setGenError(null);
                void generate();
              }}
              className="text-xs font-semibold text-[#09090B] bg-gradient-to-br from-ember-300 via-ember-400 to-ember-500 hover:shadow-[0_0_26px_-6px_rgba(250,204,21,0.65)] px-3 py-1.5 rounded-lg transition-colors"
            >
              {genError.checkFirst ? "Check again" : "Try again"}
            </button>
          </div>
        ) : error ? (
          <div role="alert" className="rounded-xl border border-ember-500/40 bg-ember-500/[0.06] p-4 text-center space-y-3">
            <p className="text-xs text-primary">{error}</p>
            <button
              type="button"
              onClick={() => void generate()}
              className="text-xs font-semibold text-[#09090B] bg-gradient-to-br from-ember-300 via-ember-400 to-ember-500 hover:shadow-[0_0_26px_-6px_rgba(250,204,21,0.65)] px-3 py-1.5 rounded-lg transition-colors"
            >
              Try again
            </button>
          </div>
        ) : !summary || !summary.hasSignal ? (
          <div className="rounded-2xl border border-default bg-surface backdrop-blur-sm p-5 text-center space-y-3">
            {/* Honest root cause, not a vague "not enough" (§3.4). The common
                cause is a call delivered WITHOUT live coaching running — "Start
                session" only opens the session; recording begins when you tap
                "Start live coaching" on the session screen. Name that, and point
                to the fix, so the rep isn't stuck re-trying the same empty step
                (§2 no error loops; AMD-006 L3 — a dead end becomes a next step). */}
            {/* Indication #3 (founder priority 2026-08-12): tell the rep WHY, and distinguish the two states.
                If audio WAS saved (the live path now persists it on Stop), this is a TRANSCRIPTION failure, not a
                lost call — say so, and that the audio is safe + recoverable. Only when there's genuinely no saved
                audio do we point to the "you have to be recording" cause. */}
            {session?.audioAssetUrl ? (
              <>
                <p className="text-xs text-primary font-medium">
                  Live transcription didn&apos;t connect for this call.
                </p>
                <p className="text-[11px] text-muted leading-relaxed">
                  Your audio <span className="text-secondary">was saved</span>, so nothing is lost —
                  the transcription service just didn&apos;t capture the words during the call (usually
                  a temporary connection issue). Recover your full review from the saved recording
                  below, or tap Rebuild.
                </p>
              </>
            ) : (
              <>
                <p className="text-xs text-primary font-medium">
                  No conversation was captured for this call yet.
                </p>
                <p className="text-[11px] text-muted leading-relaxed">
                  Live coaching has to be{" "}
                  <span className="text-secondary">recording during the call</span>{" "}
                  to capture it — opening the session isn&apos;t the same as recording
                  it. Recorded the call on your phone instead? Upload it below and the
                  coach will build your review from it. If you did record here and still
                  see this, tap Rebuild.
                </p>
              </>
            )}
            {/* Founder 2026-08-11: "even after the session so they can go back to upload."
                The upload now lives right here on the After-Pitch screen — the ONE place a
                Standard door-to-door rep lands after a call — so a phone recording / voice
                memo turns this dead end into a built review. onLabeled rebuilds the summary
                from the freshly-appended transcript (AMD-006 L3 continuity). Left-aligned
                because the card is a form, not centered prose. */}
            <div className="text-left">
              <SessionRecordingUpload
                sessionId={id}
                onLabeled={() => void generate()}
                // Lines that arrived after a lost answer build the review, named so (review round 42): re-reading
                // the call only re-read the stored review, which the lines had not built yet.
                onTranscriptArrived={generate}
                arrivedAction="Build my review"
                hasSavedRecording={!!session?.audioAssetUrl}
                recordingRemoved={!!session?.audioRemovedAt}
                // Auto-recover (#2): if the audio was saved (live capture failed but the recording is safe),
                // re-transcribe it automatically so the rep lands on the one-tap "which voice is you?" instead
                // of having to tap "Re-transcribe" first. Only when the first read of the call found it, once.
                autoRetranscribe={autoRetranscribeArmed && !!session?.audioAssetUrl}
                onAutoRetranscribe={disarmAutoRetranscribe}
                // A phone/video call uploaded here asks the rep to confirm consent too (founder 2026-11-22).
                requireConsent={isOwner && !!session && isRemoteContext(session.context)}
              />
            </div>
            <button
              type="button"
              onClick={() => void generate()}
              className="text-xs font-semibold text-[#09090B] bg-gradient-to-br from-ember-300 via-ember-400 to-ember-500 hover:shadow-[0_0_26px_-6px_rgba(250,204,21,0.65)] px-3 py-1.5 rounded-lg transition-colors"
            >
              Rebuild summary
            </button>
          </div>
        ) : isStandard ? (
          /* STANDARD (founder 2026-07-15): scores + your-read + cue loop + one
             focus + Start Next Door. The moments timeline, the "What happened"
             replay and the breakdown 3-up (You said / AI suggested / Strategy /
             Correct line) are REMOVED — they are the exact blocks crossed out in
             the spec PDF, and every one of them adds words and scrolling between
             the door just closed and the next one, which is the momentum cost the
             founder is removing. The conversation summary + timeline still live on
             the SESSION page for reliving the call (kept there, per the spec).
             Nothing honest is lost: the scores are unchanged, the read is the same
             engine, the focus is the same reconciled verdict (deriveFocus). */
          <>
            {/* Founder revision 2026-07-28 (PDF p2): post-pitch Standard order is
                scoreboard on top → after-pitch summary → next door focus. The
                "after-pitch summary" IS the "Your read" section (Narrative), which
                is auto-surfaced (defaultOpen) per "also have <Your Read>
                automatically triggered." Next Door Focus (FocusCard) lands last
                ("…then next door focus, thats it"). CueLoop is kept (existing
                component, not asked to be removed) with the review content, above
                the final focus card. */}
            <BlankReadRecovery
              sessionId={id}
              gap={detectCaptureGap(summary)}
              hasSavedRecording={!!session?.audioAssetUrl}
              autoRecovering={autoRecovering}
              autoRecoverResolved={autoRecoverResolved}
              autoRecoverOutcome={autoRecoverOutcome}
              onRecovered={() => void generate()}
              onTranscriptArrived={generate}
              arrivedAction="Build my review"
              autoRetranscribe={autoRetranscribeArmed}
              onAutoRetranscribe={disarmAutoRetranscribe}
            />
            <EmptyReadBanner summary={summary} />
            <Scoreboard scores={summary.scores} />
            <Narrative narrative={summary.narrative} defaultOpen />
            <CueLoop entries={summary.cueLoop} />
            <FocusCard focus={summary.focus} />
          </>
        ) : (
          <>
            <BlankReadRecovery
              sessionId={id}
              gap={detectCaptureGap(summary)}
              hasSavedRecording={!!session?.audioAssetUrl}
              autoRecovering={autoRecovering}
              autoRecoverResolved={autoRecoverResolved}
              autoRecoverOutcome={autoRecoverOutcome}
              onRecovered={() => void generate()}
              onTranscriptArrived={generate}
              arrivedAction="Build my review"
              autoRetranscribe={autoRetranscribeArmed}
              onAutoRetranscribe={disarmAutoRetranscribe}
            />
            <EmptyReadBanner summary={summary} />
            <Timeline moments={summary.moments} />
            {whatHappened && (
              <LearningHint
                as="block"
                category="Sales Coach · After Pitch"
                title="What happened"
                whatItIs="A neutral, factual replay of the conversation — what was actually said, without judgement. Collapsed by default; tap the row to expand it."
                why="Before you can learn from a call you have to see it as it happened, not as you remember it. Memory edits under pressure; the transcript doesn't. It stays collapsed so the recap never buries the breakdown and scores that tell you what to do next."
                how="Tap to expand the full recap when you want to re-ground in the real call; leave it collapsed to go straight to the breakdown and scores below."
                principle="You can only improve the call you actually see, not the one you wish you'd had."
              >
                <DeckCard className="p-4">
                  <CollapseToggle
                    title="What happened"
                    icon={
                      <FileText className="w-3.5 h-3.5 text-brand" aria-hidden />
                    }
                    open={showWhatHappened}
                    onToggle={() => setShowWhatHappened((v) => !v)}
                  />
                  {showWhatHappened && (
                    <p className="text-xs text-secondary leading-relaxed whitespace-pre-wrap mt-2.5">
                      {whatHappened}
                    </p>
                  )}
                </DeckCard>
              </LearningHint>
            )}
            {/* Mockup's core flow: breakdown → 3-up key moves → correct
                line → score strip. */}
            <BreakdownBlock moments={summary.moments} />
            <KeyMoves
              moments={summary.moments}
              cueLoop={summary.cueLoop}
              focus={summary.focus}
            />
            <CorrectLineCard moments={summary.moments} />
            <Scoreboard scores={summary.scores} />
            {/* Richer detail kept below the fold (§1.5 — don't delete working
                surfaces the mockup happens not to show). Focus lives in the
                3-up above when there's a breakdown; otherwise its own card. */}
            <Narrative narrative={summary.narrative} />
            <CueLoop entries={summary.cueLoop} />
            {!summary.moments.some((m) => m.isBreakdown) && (
              <FocusCard focus={summary.focus} />
            )}
          </>
        )}

        {/* Continuity. The REP gets one-tap Start Next Door (AMD-006 L3). A
            MANAGER is viewing to coach — no next door for them; scores are the
            rep's private self-assessment and aren't shown to managers (A18). */}
        {!loading && (
          <div className="space-y-2 pt-1">
            {/* Call outcome — Standard only, owner only. In Expert this is captured
                on the session page (untouched); in Standard this screen replaces it,
                so the consequence the coach measures against (§3.5) is logged right
                here, one tap, above Next Door. Append-only: re-tapping is a
                correction, never an erase. A LOSS is the most valuable data, so the
                copy never nudges toward the flattering answer (§3.5). */}
            {isStandard && isOwner && session && (
              <div className="rounded-xl border border-default bg-surface p-3 space-y-2">
                <p className="text-[11px] font-semibold text-primary">
                  How did it go?
                  {session.outcome == null && (
                    <span className="ml-1 font-normal text-muted">
                      — logging the real result is what sharpens your coaching.
                    </span>
                  )}
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {OUTCOME_ORDER.map((o) => (
                    <button
                      key={o}
                      type="button"
                      onClick={() => void recordOutcome(o)}
                      disabled={savingOutcome !== null}
                      className={`text-xs px-3 py-1.5 rounded-lg border transition-colors disabled:opacity-50 ${
                        session.outcome === o
                          ? "border-ember-400/50 bg-ember-400/10 text-brand"
                          : "border-default text-secondary hover:text-primary"
                      }`}
                    >
                      {OUTCOME_LABELS[o]}
                    </button>
                  ))}
                </div>
                {/* Deal value — only on a 'sold' outcome (Layer-1 KPI, 0205). Optional inline input (founder
                    2026-08-28), mirroring the session page so Revenue / Avg-deal-size capture the value in the
                    Standard flow instead of staying "building". */}
                {session.outcome === "sold" && (
                  <div className="flex items-end gap-2 pt-1">
                    <div className="flex-1 min-w-0 max-w-[12rem]">
                      <label className="block text-[10px] uppercase tracking-widest text-muted mb-1">
                        Deal value (optional)
                      </label>
                      <input aria-label="Deal value (optional)"
                        type="number"
                        min="0"
                        step="any"
                        value={dealDraft}
                        onChange={(e) => setDealDraft(e.target.value)}
                        placeholder={session.dealValue != null ? String(session.dealValue) : "e.g. 2500"}
                        className="w-full bg-base border border-default rounded-md px-2.5 py-1.5 text-sm text-primary placeholder:text-muted focus:outline-none focus:border-strong"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => void saveDealValue()}
                      disabled={savingDeal}
                      className="text-xs font-semibold text-brand border border-ember-400/40 hover:border-ember-400/70 bg-ember-400/5 px-3 py-1.5 rounded-md disabled:opacity-50"
                    >
                      {savingDeal ? "Saving…" : "Save value"}
                    </button>
                    {session.dealValue != null && (
                      <span className="text-[11px] text-emerald-700 dark:text-emerald-300 mb-1.5">
                        Recorded: {session.dealValue.toLocaleString()}
                      </span>
                    )}
                  </div>
                )}
              </div>
            )}
            {/* Skippable outcome intercept (founder 2026-08-29): fires when the rep taps Start Next Door with no
                outcome logged — the moment they'd otherwise leave it blank. One tap records it and moves on; "Skip"
                moves on without one (never a forced field → no garbage taps, §3.5). This is the adoption lever for
                Layer-1 KPIs, which starve at ~10% capture because the control below the fold gets scrolled past. */}
            {isOwner && outcomePromptOpen && session && (
              <div className="rounded-xl border border-ember-400/50 bg-ember-400/[0.07] p-3 space-y-2">
                <p className="text-[11px] font-semibold text-primary">
                  Before the next door — how did this one go?
                  <span className="ml-1 font-normal text-muted">A loss teaches the most; log the real result.</span>
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {OUTCOME_ORDER.map((o) => (
                    <button
                      key={o}
                      type="button"
                      onClick={async () => { await recordOutcome(o); await proceedToNextDoor(); }}
                      disabled={savingOutcome !== null || starting}
                      className="text-xs px-3 py-1.5 rounded-lg border border-ember-400/40 bg-ember-400/10 text-brand hover:border-ember-400/70 transition-colors disabled:opacity-50"
                    >
                      {OUTCOME_LABELS[o]}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => void proceedToNextDoor()}
                  disabled={starting}
                  className="text-[11px] text-muted underline decoration-dotted hover:text-secondary disabled:opacity-50"
                >
                  Skip for now
                </button>
              </div>
            )}
            {isOwner ? (
              <LearningHint
                as="block"
                category="Sales Coach · After Pitch"
                title="Start Next Door"
                whatItIs="Opens your next session in one tap, carrying this call's context (territory, approach, offer) forward."
                why="The debrief is only worth doing if it changes the very next call. This closes the loop between reviewing and doing so nothing stalls you on the driveway."
                how="Read your Next Door Focus above, then tap this to walk into the next door with that one fix in mind."
                principle="Learning that doesn't reach the next door is just a nice feeling — the point is the next knock."
              >
                <LoadingButton
                  pending={starting}
                  onClick={() => void startNextDoor()}
                  disabled={!session || starting || nextDoorError?.maybe === true}
                  icon={<ChevronRight className="w-4 h-4" aria-hidden />}
                  spinnerClassName="w-4 h-4"
                  className="w-full inline-flex items-center justify-center gap-2 text-sm font-bold text-[#09090B] bg-gradient-to-br from-ember-300 via-ember-400 to-ember-500 hover:shadow-[0_0_26px_-6px_rgba(250,204,21,0.65)] disabled:opacity-50 px-4 py-3 rounded-xl transition-colors"
                >
                  Start Next Door
                </LoadingButton>
                {nextDoorError && (
                  <p role="alert" className="mt-2 text-xs text-primary text-center leading-relaxed">
                    {nextDoorError.text}
                    {nextDoorError.maybe && (
                      <>
                        {" "}
                        <Link href="/dashboard/sales-coach/sessions" className="font-semibold text-brand underline">
                          Open your sessions
                        </Link>
                      </>
                    )}
                  </p>
                )}
              </LearningHint>
            ) : (
              summary?.hasSignal && (
                <p className="text-[10px] text-muted text-center px-4">
                  Manager view — for coaching this rep&apos;s growth. Their
                  self-assessment scores stay private to them.
                </p>
              )
            )}
            {/* This "Replay conversation" / "Back to session" link goes to [id] to re-read the full transcript.
                In STANDARD that loops (the redirect sends ended sessions back to After-Pitch) AND is redundant —
                the transcript is already inline on this page (the "Conversation transcript" recap) — so hide it in
                Standard. In EXPERT [id] doesn't redirect, so it correctly opens the full session. (Founder opt-a
                2026-08-12; the header back-link above is the real "back" for Standard.) */}
            {!isStandard && (
              <LearningHint
                as="block"
                category="Sales Coach · After Pitch"
                title={isOwner ? "Replay conversation" : "Back to session"}
                whatItIs="Returns you to the full session so you can re-read the exchange line by line."
                why="A summary compresses; sometimes the fix is in an exact phrase. Going back to the source keeps your read honest instead of relying on the condensed version."
                how="Use this when a moment in the breakdown or cue loop above needs the surrounding context to make sense."
                principle="When the summary and your memory disagree, the transcript is the tiebreaker."
              >
                <Link
                  href={`/dashboard/sales-coach/${id}`}
                  className="block text-center text-xs text-secondary hover:text-primary py-1"
                >
                  <LinkProgress />
                  {isOwner ? "Replay conversation" : "Back to session"}
                </Link>
              </LearningHint>
            )}
          </div>
        )}

        {/* Footer — mockup's signature line, honest: no fabricated version. */}
        <p className="text-center text-[10px] text-muted pt-2">
          Sales Coach · Personalized coaching
        </p>
      </div>
    </div>
  );
}

/* ─── Shared collapse affordance ─────────────────────────────────────
   Authored ONCE (A13 — this is the 3rd collapsible section; author the
   space by category, not per-incident) and reused by every collapsible
   card so the tap affordance stays identical (A18 label consistency,
   A21 one idiom). Same click behaviour as the original "What happened"
   toggle — mirroring the founder's reference, not redesigning it. */
function CollapseToggle({
  title,
  icon,
  open,
  onToggle,
  prominent = false,
}: {
  title: string;
  icon?: ReactNode;
  open: boolean;
  onToggle: () => void;
  /** Render as a bold, high-visibility amber button (founder 2026-08-04: make
   *  "Your read" a button that's easily seen on the after-pitch screen). */
  prominent?: boolean;
}) {
  if (prominent) {
    return (
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="w-full flex items-center justify-between gap-3 rounded-xl border border-ember-400/60 bg-ember-400/15 px-4 py-3.5 text-left shadow-[0_0_22px_-6px_rgba(250,204,21,0.55)] transition-colors hover:bg-ember-400/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-300"
      >
        <span className="flex items-center gap-2.5">
          {icon ?? <Lightbulb className="w-5 h-5 text-ember-700 dark:text-ember-300" aria-hidden />}
          <span className="text-base font-bold text-primary">{title}</span>
        </span>
        <span className="flex items-center gap-2 shrink-0">
          <span className="text-[11px] font-bold uppercase tracking-wide text-ember-700 dark:text-ember-200">
            {open ? "Hide" : "Tap to open"}
          </span>
          <ChevronDown
            className={`w-5 h-5 text-ember-700 dark:text-ember-200 transition-transform ${open ? "rotate-180" : ""}`}
            aria-hidden
          />
        </span>
      </button>
    );
  }
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={open}
      className="w-full flex items-center justify-between gap-2 text-left"
    >
      <span className="flex items-center gap-1.5">
        {icon}
        <span className="text-sm font-semibold text-primary">{title}</span>
      </span>
      <span className="flex items-center gap-1.5 shrink-0">
        {!open && <span className="text-[10px] text-muted">Tap to read</span>}
        <ChevronDown
          className={`w-4 h-4 text-muted transition-transform ${
            open ? "rotate-180" : ""
          }`}
          aria-hidden
        />
      </span>
    </button>
  );
}

/* ─── Timeline hero ──────────────────────────────────────────────── */
function Timeline({ moments }: { moments: Moment[] }) {
  if (moments.length === 0) return null;
  return (
    <LearningHint
      as="block"
      category="Sales Coach · After Pitch"
      title="Conversation timeline"
      whatItIs="The shape of the whole call at a glance — each dot is a moment (opener, discovery, objection, close). The bright, glowing amber dot is where the call broke down."
      why="Sales calls turn on a few pivotal moments, not every sentence. Seeing the arc lets you find the moment that mattered instead of re-litigating the whole conversation."
      how="Scan left to right for the glowing amber dot — that's the breakdown detailed just below. The timestamps orient you to when each moment happened."
      principle="Every call has a hinge moment; find it and you find where to improve."
    >
      <section className="rounded-2xl border border-default bg-surface backdrop-blur-sm p-4">
        {/* pt-3 so the breakdown dot's ring+glow clears the clip — overflow-x
            forces overflow-y:auto, which was cutting the circle at the top. */}
        <div className="flex items-start gap-2 overflow-x-auto pt-3 pb-1">
          {moments.map((m, i) => (
          <div key={i} className="flex-1 min-w-[62px] text-center">
            <div className="relative flex items-center justify-center h-4 mb-2">
              {/* continuous track — a segment left and right of each node so
                  the dots read as one connected timeline (mockup). */}
              {i > 0 && (
                <span className="absolute right-1/2 top-1/2 h-px w-full -translate-y-1/2 bg-ink-200 dark:bg-white/12" />
              )}
              {i < moments.length - 1 && (
                <span className="absolute left-1/2 top-1/2 h-px w-full -translate-y-1/2 bg-ink-200 dark:bg-white/12" />
              )}
              {/* breakdown = the brightest node (mockup's highlight) but kept
                  in our ember accent, not the PDF's yellow (docs/BRAND.md). */}
              <span
                className={`relative z-10 rounded-full ${
                  m.isBreakdown
                    ? "w-4 h-4 bg-ember-400 ring-4 ring-ember-400/25 shadow-[0_0_14px_-1px_rgba(250,204,21,0.8)]"
                    : "w-2.5 h-2.5 bg-ink-400 dark:bg-white/25"
                }`}
              />
            </div>
            {m.timestampLabel && (
              <p
                className={`text-[11px] font-bold ${
                  m.isBreakdown ? "text-brand" : "text-primary"
                }`}
              >
                {m.timestampLabel}
              </p>
            )}
            <p
              className={`text-[10px] leading-tight mt-0.5 ${
                m.isBreakdown ? "text-amber-700 dark:text-amber-300 font-semibold" : "text-muted"
              }`}
            >
              {m.label}
            </p>
            {/* Customer-sentiment direction at this moment — §A21 parity with the
                summary-surface timeline (founder 2026-07-07). */}
            {m.sentiment === "warming" && (
              <p className="text-[10px] text-emerald-600 dark:text-emerald-400 leading-none mt-0.5" title="customer warming">
                ↗
              </p>
            )}
            {m.sentiment === "cooling" && (
              <p className="text-[10px] text-amber-600 dark:text-amber-400 leading-none mt-0.5" title="customer cooling">
                ↘
              </p>
            )}
          </div>
          ))}
        </div>
      </section>
    </LearningHint>
  );
}

/* ─── Breakdown block (burnt amber, our identity's "danger") ─────── */
function BreakdownBlock({ moments }: { moments: Moment[] }) {
  const b = moments.find((m) => m.isBreakdown);
  if (!b) return null;
  return (
    <LearningHint
      as="block"
      category="Sales Coach · After Pitch"
      title="Where it broke down"
      whatItIs="The single moment the call turned against you — when it happened and what shifted the customer away."
      why="One clear breakdown you can name and fix beats a vague sense the call 'went badly.' Naming the exact moment is what makes it coachable."
      how="Read what happened here, then the three cards just below break it into what you said, the better move, and the one strategy to carry forward."
      principle="You can't fix a call you can only describe as 'off' — name the moment, then change it."
    >
      <section className="rounded-xl overflow-hidden border border-ember-700/50">
        <div className="bg-ember-800 px-4 py-2.5 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-ember-50 shrink-0" aria-hidden />
          <p className="text-xs font-bold text-ember-50">
            {b.timestampLabel ? `${b.timestampLabel} · ` : ""}
            {b.label}
          </p>
        </div>
        <div className="bg-ember-800/[0.08] p-4">
          <p className="text-xs text-secondary leading-relaxed">
            {b.note ??
              (b.customerLine
                ? `Customer: “${b.customerLine}”`
                : "The call lost momentum here.")}
          </p>
        </div>
      </section>
    </LearningHint>
  );
}

/* ─── Key moves (mockup's 3-up: You said / AI suggested / Strategy) ─
   Every cell is real, single-sourced data — NO fabricated benchmark.
   The mockup's "Outcome: top reps convert X% higher" is replaced by a
   forward-looking Strategy upgrade drawn from the same focus the engine
   already computes (§A21 compose, don't fork; §3.4 no invented stats). */
function KeyMoves({
  moments,
  cueLoop,
  focus,
}: {
  moments: Moment[];
  cueLoop: CueLoopEntry[];
  focus: Summary["focus"];
}) {
  const b = moments.find((m) => m.isBreakdown);
  // Needs the breakdown moment (You said / AI suggested hang off it). With no
  // breakdown, the standalone Focus card carries the strategy instead.
  if (!b) return null;
  const youSaid = b.repLine;
  const suggested = cueLoop[0]?.cueText ?? b.correction?.correctLine ?? null;
  const strategy = focus?.focus ?? "Keep doing what worked — nothing broke.";
  return (
    <div className="grid grid-cols-3 gap-2">
      <LearningHint
        as="block"
        category="Sales Coach · After Pitch"
        title="You said"
        whatItIs="The exact line you used at the moment the call turned — pulled verbatim from the transcript, not paraphrased."
        why="Seeing your own words at the hinge moment is what makes the lesson stick. A paraphrase lets you off the hook; the real line is the thing to change."
        how="Read it next to the AI-suggested move to feel the difference between what you did and what lands better."
        principle="Change starts with seeing exactly what you said, not a kinder version of it."
      >
        <div className="rounded-xl border border-default bg-surface p-3 h-full">
          <div className="flex items-center gap-1 mb-1.5">
            <Quote className="w-3 h-3 text-muted" aria-hidden />
            <p className="text-[9px] uppercase tracking-wide text-muted font-bold">
              You said
            </p>
          </div>
          <p className="text-[11px] text-secondary leading-snug">
            {youSaid ? `“${youSaid}”` : "—"}
          </p>
        </div>
      </LearningHint>
      <LearningHint
        as="block"
        category="Sales Coach · After Pitch"
        title="AI suggested"
        whatItIs="The move the coach would have made at that moment — the specific alternative to what you said."
        why="A critique that only says 'that was wrong' teaches nothing. Handing you the concrete better line is what turns the breakdown into a repeatable skill."
        how="Say this version out loud once. The point isn't to memorise it — it's to feel the shape of the better move so it's there next door."
        principle="The fix has to be a line you could actually say, not just a note that you erred."
      >
        <div className="rounded-xl border border-ember-400/30 bg-ember-400/[0.05] p-3 h-full">
          <div className="flex items-center gap-1 mb-1.5">
            <Sparkles className="w-3 h-3 text-brand" aria-hidden />
            <p className="text-[9px] uppercase tracking-wide text-brand font-bold">
              AI suggested
            </p>
          </div>
          <p className="text-[11px] text-secondary leading-snug">
            {suggested ? `“${suggested}”` : "—"}
          </p>
        </div>
      </LearningHint>
      <LearningHint
        as="block"
        category="Sales Coach · After Pitch"
        title="Strategy upgrade"
        whatItIs="One short piece of advice to carry into your very next pitch — forward-looking, not a score on this one."
        why="A debrief only pays off if it changes the next conversation. This is the single strategic adjustment worth taking to the next door, drawn from how this call actually went — never an invented benchmark."
        how="Hold just this one thing in mind at the next door. It's the same focus as the Next Door card below, condensed to a glance."
        principle="The point of reviewing a call is the next call — carry one upgrade, not ten regrets."
      >
        <div className="rounded-xl border border-default bg-surface p-3 h-full">
          <div className="flex items-center gap-1 mb-1.5">
            <TrendingUp className="w-3 h-3 text-emerald-600 dark:text-emerald-400" aria-hidden />
            <p className="text-[9px] uppercase tracking-wide text-emerald-700 dark:text-emerald-300 font-bold">
              Strategy upgrade
            </p>
          </div>
          <p className="text-[11px] text-secondary leading-snug">{strategy}</p>
        </div>
      </LearningHint>
    </div>
  );
}

/* ─── Correct line (the deliverable rewrite + why it works) ──────── */
function CorrectLineCard({ moments }: { moments: Moment[] }) {
  const b = moments.find((m) => m.isBreakdown);
  if (!b?.correction) return null;
  return (
    <LearningHint
      as="block"
      category="Sales Coach · After Pitch"
      title="Correct line"
      whatItIs="The full version of the line to use instead — the exact words, plus what they do to the conversation."
      why="The three-up above shows the move at a glance; this is the whole line spelled out so you could deliver it verbatim, and the 'why' tells you what it changes so you can adapt it in your own voice."
      how="Read the line, then the why beneath it. Aim to reproduce the effect — moving the customer to think — not to recite the words."
      principle="A correction you understand the effect of is one you can use everywhere, not just this once."
    >
      <section className="rounded-xl overflow-hidden border border-ember-400/40">
        <div className="bg-ember-400/[0.1] px-4 py-2">
          <p className="text-xs font-bold text-brand">Correct line</p>
        </div>
        <div className="bg-ember-400/[0.04] p-4 space-y-1.5">
          <p className="text-xs text-primary leading-relaxed">
            {b.correction.correctLine}
          </p>
          <p className="text-[11px] text-secondary leading-relaxed border-t border-default pt-2">
            {b.correction.whyItWorks}
          </p>
        </div>
      </section>
    </LearningHint>
  );
}

/* EMPTY-READ banner (founder 2026-08-14 "show the exact issue"): a TWO-SIDED call whose coaching write-up came
   back empty (no capture gap → BlankReadRecovery stays silent) otherwise shows a blank "Your read" with no
   reason. Name it honestly (the honesty thesis). Returns null for a healthy read or a one-sided gap (owned by
   BlankReadRecovery) — the classification is the pure, tested diagnoseAfterPitchRead. */
function EmptyReadBanner({ summary }: { summary: Summary | null }) {
  const issue = diagnoseAfterPitchRead({ summary });
  if (!issue) return null;
  return (
    <section className="rounded-2xl border border-default bg-surface/60 p-4">
      <p className="text-xs text-primary font-medium">{issue.title}</p>
      <p className="text-[11px] text-muted leading-relaxed mt-1">{issue.detail}</p>
    </section>
  );
}

/* ─── Narrative (reused growth review — tone law: strengths first) ─
   Titled "Your read" in the UI. defaultOpen lets a caller auto-expand it —
   Standard passes it so "Your Read" is auto-surfaced on the post-pitch screen
   (founder revision 2026-07-28: "also have <Your Read> automatically triggered").
   Expert leaves it collapsed (defaultOpen defaults false). */
function Narrative({
  narrative,
  defaultOpen = false,
}: {
  narrative: Summary["narrative"];
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  // Founder 2026-08-04: show "Your read" on EVERY after-pitch. We no longer hide the section when
  // the narrative is empty — instead it always renders, with an honest short state on a call too
  // thin to review (§3.4: present every time, but never a fabricated read).
  return (
      <section className="rounded-2xl border border-ember-400/25 bg-ember-400/[0.04] shadow-[0_0_34px_-12px_rgba(250,204,21,0.4)] p-4 space-y-3">
        <CollapseToggle
          title="Your read"
          prominent
          open={open}
          onToggle={() => setOpen((v) => !v)}
        />
        {open && (
        <>
        {!narrative.hasSignal && (
          // Short-call feedback (founder priority 2026-08-12: "as long as there's audio conversation there needs
          // to be a system feedback"). This section only renders when the after-pitch HAS signal (scores /
          // moments / cue loop all co-exist with a thin narrative — see afterPitch.ts hasSignal gate), so a thin
          // narrative NEVER means "nothing to learn". Don't dead-end on "too short"; point to the real feedback
          // that IS on this screen. A full authored read still needs a fuller pitch (§3.4 — don't fabricate one).
          <p className="text-xs text-secondary leading-relaxed">
            Your written read is being rebuilt — your scores and your{" "}
            <span className="text-primary">Next Door Focus</span> below are built from what actually
            happened, so there&apos;s something to work on right now. Tap Rebuild if it doesn&apos;t fill in.
          </p>
        )}
        {narrative.strengths.length > 0 && (
          <LearningHint
            as="block"
            category="Sales Coach · After Pitch"
            title="What you did well"
            whatItIs="The specific things that worked in this call, each tied to an actual moment from the conversation."
            why="Growth advice that only lists faults teaches you to distrust your instincts. Naming what worked tells you what to keep doing under pressure."
            how="Note these as your repeatable strengths — the moves to lean on again at the next door."
            principle="Protect what works before you fix what doesn't."
          >
          <div>
            <div className="flex items-center gap-1.5 mb-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden />
              <h3 className="text-[10px] uppercase tracking-widest font-bold text-emerald-700 dark:text-emerald-300">
                What you did well
              </h3>
            </div>
            <ul className="space-y-1.5">
            {narrative.strengths.map((s, i) => (
              <li key={i} className="text-xs text-secondary leading-relaxed">
                <span className="text-primary font-medium">{s.point}</span>
                {s.example && (
                  <span className="block text-[11px] text-muted mt-0.5 italic">
                    “{s.example}”
                  </span>
                )}
              </li>
            ))}
            </ul>
          </div>
          </LearningHint>
        )}
        {narrative.growthAreas.length > 0 && (
          <LearningHint
            as="block"
            category="Sales Coach · After Pitch"
            title="Opportunities to grow"
            whatItIs="Where the call could improve — each opportunity paired with a concrete next step, not just a criticism."
            why="A gap without a next step is just discouragement. Pairing each one with an action is what turns a weakness into a plan."
            how="Pick the one that shows up most often across your calls and work it first — you don't have to fix all of these at once."
            principle="An opportunity without a next step is a complaint; with one, it's a plan."
          >
          <div>
            <div className="flex items-center gap-1.5 mb-1.5">
              <Lightbulb className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" aria-hidden />
              <h3 className="text-[10px] uppercase tracking-widest font-bold text-amber-700 dark:text-amber-300">
                Opportunities to grow
              </h3>
            </div>
            <ul className="space-y-1.5">
            {narrative.growthAreas.map((g, i) => (
              <li key={i} className="text-xs text-secondary leading-relaxed">
                <span className="text-primary font-medium">{g.opportunity}</span>
                <span className="block text-[11px] text-brand mt-0.5">
                  Next step: {g.nextStep}
                </span>
              </li>
            ))}
            </ul>
          </div>
          </LearningHint>
        )}
        {narrative.closing && (
          <p className="text-xs text-secondary italic border-t border-default pt-2.5">
            {narrative.closing}
          </p>
        )}
        </>
        )}
      </section>
  );
}

/* ─── Private scoreboard (self-assessment, evidenced — A11/A18) ──── */
function Scoreboard({ scores }: { scores: ScoreCategory[] }) {
  const [reviewOpen, setReviewOpen] = useState(false);
  if (scores.length === 0) return null;
  return (
      <section className="rounded-2xl border border-default bg-surface backdrop-blur-sm p-4 space-y-3">
        <div className="flex items-center justify-between">
          <LearningHint
            as="inline-block"
            category="Sales Coach · After Pitch"
            title="Private to you"
            whatItIs="A privacy marker: these scores are visible only to you, never to your manager or teammates."
            why="Self-assessment only stays honest when it's unobserved. If a manager could see these, you'd start scoring for them instead of for the truth — and the mirror would break."
            how="Score yourself candidly here. What your coach sees is your growth narrative, not these numbers."
            principle="The moment a self-score has an audience, it stops measuring you and starts performing."
          >
            <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-primary">
              Your scores
              <span className="text-[10px] text-muted font-normal">Private to you</span>
            </span>
          </LearningHint>
        </div>
        <LearningHint
          as="block"
          category="Sales Coach · After Pitch"
          title="Score strip"
          whatItIs="The dimensions of the call scored at a glance — each cell is one aspect of how the conversation went."
          why="A single overall number hides where you actually stand. Breaking it into dimensions tells you which specific skill to work, not just 'do better.'"
          how="Scan for your lowest cell, then tap Score Assessment Review below to read exactly what pulled it down."
          principle="One overall score tells you how you feel; the dimensions tell you what to change."
        >
        <div className="grid grid-cols-4 gap-1.5">
          {scores.map((c) => (
          <div
            key={c.key}
            className="rounded-lg border border-default bg-surface/40 p-2 text-center flex flex-col"
          >
            {/* Fixed 2-line label box so a wrapping label (e.g. "Talk /
                Listen") doesn't push its number lower than the rest — every
                number lands on the same baseline. */}
            <p className="text-[9px] uppercase tracking-wide text-muted font-bold leading-tight min-h-[1.5rem] flex items-center justify-center">
              {c.label}
            </p>
            <p className="text-sm font-bold text-primary mt-1">{c.display}</p>
          </div>
          ))}
        </div>
        </LearningHint>
        {/* Every number carries its evidence — no naked verdicts (A11).
            Collapsed behind "Score Assessment Review" just under the ratings
            (founder 2026-07-03), same tap-to-expand logic as "What happened"
            via the shared CollapseToggle (A13/A21). */}
        <LearningHint
          as="block"
          category="Sales Coach · After Pitch"
          title="Score Assessment Review"
          whatItIs="The evidence behind every number — the rationale, and where possible the exact line from the call that earned it. Collapsed by default; tap to expand."
          why="A naked score is a verdict you can't learn from or trust. Tying each number to real evidence is what keeps this honest instead of arbitrary. It sits collapsed so the strip stays scannable and you open the detail only when you want it."
          how="Tap Score Assessment Review, then read the rationale and citation for any score that surprised you — that's the part you can actually act on."
          principle="A score without its reason is an opinion; a score with its evidence is a lesson."
        >
        <div>
          <CollapseToggle
            title="Score Assessment Review"
            open={reviewOpen}
            onToggle={() => setReviewOpen((v) => !v)}
          />
          {reviewOpen && (
          <ul className="space-y-1.5 pt-1 mt-1">
            {scores.map((c) => (
            <li key={c.key} className="text-[11px] leading-relaxed">
              <span className="text-secondary font-medium">{c.label}</span>
              <span className="text-muted"> — {c.rationale}</span>
              {c.citation && (
                <span className="block text-[10px] text-muted italic mt-0.5">
                  “{c.citation}”
                </span>
              )}
            </li>
            ))}
          </ul>
          )}
        </div>
        </LearningHint>
        <LearningHint
          as="block"
          category="Sales Coach · After Pitch"
          title="Not a ranking"
          whatItIs="The framing that governs this whole scoreboard: it measures this call against your own growth, and only you see it."
          why="The instant scores become a ranking, they stop measuring improvement and start measuring status — and honest self-assessment dies. This line is the guardrail that keeps the scoreboard a growth tool."
          how="Read your scores as 'better or worse than my last call,' never 'better or worse than my teammate.'"
          principle="Compare yourself to your last door, not to the person at the next one."
        >
          <p className="text-[10px] text-muted pt-1 border-t border-default">
            A mirror of this one call against your own growth — not a ranking. Only
            you see these.
          </p>
        </LearningHint>
      </section>
  );
}

/* ─── Cue loop (what the coach cued → did you use it) ────────────── */
function CueLoop({ entries }: { entries: CueLoopEntry[] }) {
  const [open, setOpen] = useState(false);
  if (entries.length === 0) return null;
  const badge = (e: CueLoopEntry) => {
    if (!e.determination)
      return { text: "—", cls: "text-muted border-default" };
    if (e.determination === "followed")
      return { text: "Used", cls: "text-emerald-700 dark:text-emerald-300 border-emerald-500/30" };
    if (e.determination === "partial")
      return { text: "Partly", cls: "text-amber-700 dark:text-amber-300 border-amber-500/30" };
    return { text: "Not used", cls: "text-muted border-default" };
  };
  return (
    <LearningHint
      as="block"
      category="Sales Coach · After Pitch"
      title="What the coach cued"
      whatItIs="The live prompts the coach gave you mid-call, and whether you used each one — Used, Partly, or Not used. Collapsed by default; tap the header to expand."
      why="A cue you ignored and a cue you used teach different lessons. Closing the loop between advice and action is how you find out which coaching actually reaches you in the moment."
      how="Tap to expand, then look at the 'Not used' rows without guilt — they show where in-the-moment help isn't landing yet, which is the most useful thing to practice."
      principle="Guidance only counts when it changes what you do while the door is still open."
    >
      <section className="rounded-2xl border border-default bg-surface backdrop-blur-sm p-4 space-y-3">
        <CollapseToggle
          title="What the coach cued"
          icon={<Radio className="w-3.5 h-3.5 text-brand" aria-hidden />}
          open={open}
          onToggle={() => setOpen((v) => !v)}
        />
        {open && (
        <ul className="space-y-2">
          {entries.map((e, i) => {
          const b = badge(e);
          return (
            <li
              key={i}
              className="rounded-lg border border-default bg-surface/30 p-2.5"
            >
              <div className="flex items-start justify-between gap-2">
                <p className="text-xs text-secondary leading-relaxed flex-1">
                  {e.timestampLabel && (
                    <span className="text-[10px] text-muted mr-1">
                      {e.timestampLabel}
                    </span>
                  )}
                  “{e.cueText}”
                </p>
                <span
                  className={`shrink-0 text-[10px] px-1.5 py-0.5 rounded border ${b.cls}`}
                >
                  {b.text}
                </span>
              </div>
              {e.determination && (
                <p className="text-[10px] text-muted mt-1">
                  {e.source === "rep_marked"
                    ? "You marked this."
                    : "Inferred from what you said next."}
                  {e.evidence ? ` — “${e.evidence}”` : ""}
                </p>
              )}
            </li>
          );
        })}
        </ul>
        )}
      </section>
    </LearningHint>
  );
}

/* ─── Next Door Focus (the ONE thing) + primary CTA sits below ──── */
function FocusCard({ focus }: { focus: Summary["focus"] }) {
  if (!focus) {
    return (
      <LearningHint
        as="block"
        category="Sales Coach · After Pitch"
        title="Next Door Focus"
        whatItIs="The one thing to carry into your next call. This time, nothing stood out — so the guidance is to keep doing what worked."
        why="Manufacturing a 'fix' when the call went well would train you to distrust good instincts. An honest coach says 'keep going' when that's the truth."
        how="Walk into the next door repeating what worked, not hunting for a problem that isn't there."
        principle="Not every call needs a fix — inventing one is its own mistake."
      >
        <section className="rounded-xl border border-ember-400/40 bg-ember-400/[0.06] p-4">
          <div className="flex items-center gap-1.5 mb-1">
            <Target className="w-4 h-4 text-brand" aria-hidden />
            <h2 className="text-sm font-bold text-primary">Next Door Focus</h2>
          </div>
          <p className="text-xs text-secondary leading-relaxed">
            No single fix stood out this time — keep doing what worked.
          </p>
        </section>
      </LearningHint>
    );
  }
  return (
    <LearningHint
      as="block"
      category="Sales Coach · After Pitch"
      title="Next Door Focus"
      whatItIs="The single most important thing to fix on your very next call — one focus, with a concrete next step."
      why="A debrief that hands you ten things to fix changes nothing. Narrowing to one keeps the next door achievable, and one real change per call compounds fast."
      how="Hold just this one thing in mind at the next door. Ignore the rest for now — you'll surface the next focus after that call."
      principle="One fix you actually apply beats ten you only nodded at."
    >
      <section className="rounded-xl border border-ember-400/50 bg-ember-400/[0.08] p-4 space-y-1.5">
      <div className="flex items-center gap-1.5">
        <Target className="w-4 h-4 text-brand" aria-hidden />
        <h2 className="text-sm font-bold text-primary">Next Door Focus</h2>
      </div>
      <p className="text-sm text-primary font-semibold leading-snug">
        {focus.focus}
      </p>
      <p className="text-xs text-secondary leading-relaxed">
        <span className="inline-flex items-center gap-1 text-brand">
          <Repeat className="w-3 h-3" aria-hidden /> Next step:
        </span>{" "}
        {focus.why}
      </p>
      </section>
    </LearningHint>
  );
}
