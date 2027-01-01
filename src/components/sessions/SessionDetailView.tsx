"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import {
  ArrowLeft,
  Loader2,
  Sparkles,
  CheckCircle2,
  Lightbulb,
  Square,
  FileText,
  HelpCircle,
  Target,
} from "lucide-react";
import TopBar from "@/components/layout/TopBar";
import { SessionCoachTools } from "@/components/sales-coach/SessionCoachTools";
import { SessionTranscript } from "@/components/sales-coach/SessionTranscript";
import { PitchScorePanel } from "@/components/sales-coach/PitchScorePanel";
import {
  PivotAndScores,
  type PivotMoment,
  type SalesMoment,
  type SalesIntel,
} from "@/components/sales-coach/PivotAndScores";
import { LoadingButton } from "@/components/sales-coach/ui/LoadingButton";
import { LinkProgress } from "@/components/sales-coach/ui/NavigationProgress";
import { SessionRecordingUpload } from "@/components/sales-coach/SessionRecordingUpload";
import { LiveCoachingPanel } from "@/components/sales-coach/LiveCoachingPanel";
import { LiveListen } from "@/components/remote-sales/LiveListen";
import { CallLiveTips } from "@/components/remote-sales/CallLiveTips";
import { CallLiveListens } from "@/components/remote-sales/CallLiveListens";
import { LearningHint } from "@/components/learning/LearningHint";
import { speakerName } from "@/lib/coach/v5/speakerName";
import { isSalesCall } from "@/lib/coach/v5/salesOnly";
import LoadFailedLine from "@/components/ui/LoadFailedLine";
import StillRunningLine from "@/components/ui/StillRunningLine";
import { BUSY_RUN_NONE, BUSY_RUN_UNREAD, busyRunSentence, comesBackSentence, lostRunEndsAt, lostVerdict, markLost, stableKey, startLostRun, stoppedRunLine, type LostRead, type LostRun } from "@/lib/http/lostAnswer";
import { keepRun, readHold, runOfHold } from "@/lib/http/heldRunStore";
import { useLatestOnly } from "@/lib/hooks/useLatestOnly";
import { useHeldRun } from "@/lib/hooks/useHeldRun";
import { madeSincePress } from "@/lib/http/madeSincePress";
import { answerMayHaveLanded } from "@/lib/http/fetchJson";
import { useExperienceMode } from "@/components/experience/ExperienceModeProvider";
import {
  OUTCOME_LABELS,
  OUTCOME_ORDER,
  type SalesOutcome,
} from "@/lib/coach/v5/outcomeLabels";
import { CONTEXT_LABEL, isRemoteContext, type SalesContext } from "@/lib/coach/sessionContext";
import { StageChips } from "@/components/sales-coach/StageChips";
import { TrackerHitChips } from "@/components/sales-coach/TrackerHitChips";
import { RemoteCallPanel } from "@/components/sales-coach/RemoteCallPanel";
import { FeedbackRequest } from "@/components/sales-coach/FeedbackRequest";
import { FeedbackMark } from "@/components/sales-coach/FeedbackMark";
import { ShareWithColleague } from "@/components/remote-sales/ShareWithColleague";
import { PrivateCallToggle } from "@/components/remote-sales/PrivateCallToggle";
import { FollowThroughPanel } from "@/components/sales-coach/FollowThroughPanel";
import { RemoteCallComments } from "@/components/remote-sales/RemoteCallComments";
import { MeetingDebrief } from "@/components/remote-sales/MeetingDebrief";
import { MacroCallView } from "@/components/remote-sales/MacroCallView";
import { CallPipelineLink } from "@/components/remote-sales/CallPipelineLink";
import { CallContacts } from "@/components/remote-sales/CallContacts";
import { ScenarioFromCallLink } from "@/components/remote-sales/ScenarioFromCallLink";
import { CallAccessGrants } from "@/components/remote-sales/CallAccessGrants";
import { HiddenCallNotice } from "@/components/remote-sales/HiddenCallNotice";
import { RenameCall } from "@/components/remote-sales/RenameCall";
import { CallNotes } from "@/components/remote-sales/CallNotes";
import { CustomBriefs } from "@/components/remote-sales/CustomBriefs";
import { TopicSections } from "@/components/remote-sales/TopicSections";
import { useRemoteConfined } from "@/components/remote-sales/RemoteConfined";
import { PickYourVoice } from "@/components/remote-sales/PickYourVoice";
import { ShareWithCustomer } from "@/components/remote-sales/ShareWithCustomer";
import { CallCategoryPicker } from "@/components/remote-sales/CallCategoryPicker";
import { ConsentStatus } from "@/components/remote-sales/RecordingConsent";
import { useRemoteMacroMode } from "@/lib/hooks/useRemoteMacroMode";
import { Collapsible } from "@/components/ui/Collapsible";
import { useCurrentUserId } from "@/lib/hooks/useCurrentUserId";
import { audioBaseIso } from "@/lib/coach/v5/segmentTiming";
import { sendJson } from "@/lib/http/fetchJson";
import { fetchJson } from "@/lib/http/fetchJson";
import { plainBrief } from "@/lib/coach/v5/briefText";
import { namingSignedOut } from "@/lib/http/signedOut";
import { freedRunLine, heldRunLine, usePaidRunHold } from "@/lib/http/usePaidRunHold";
import { UnsavedResult } from "@/components/system/UnsavedResult";

/**
 * /dashboard/sales-coach/[id] — session review surface.
 *
 * Shows the diarized transcript + the post-call growth review (tone law:
 * strengths first, then growth-as-opportunity) + the four C.A.R.E
 * features (summarize / spawn task / ask coach / decision dialogue),
 * each reusing the existing engine (§A21).
 */

type Segment = {
  id: string;
  speaker: "agent" | "customer" | "unknown";
  text: string;
  seq: number;
};
type Session = {
  /** The rep who took the call — only they confirm recording consent (founder 2026-11-22). */
  agentId?: string;
  id: string;
  context: SalesContext;
  // Coaching kind (0237): 'sales' | 'meeting' | 'huddle'. The API already returned it; the type
  // did not name it. Needed so the Pitch Score panel does not offer to grade a team huddle
  // against a door-to-door rubric and then 409 the person who pressed the button.
  sessionKind?: string;
  /** False when the call was started without the scoring rubric (0565). Absent from an older API → scored. */
  rubricScored?: boolean;
  clientLabel: string | null;
  status: "active" | "ended" | "reviewed";
  startedAt: string;
  /** Live recorder start on spoken_at's clock (0300); read via audioBaseIso. Absent from an older API → started_at. */
  audioStartedAt?: string | null;
  // Phase 2 capture.
  territory: string | null;
  approach: string | null;
  offer: string | null;
  outcome: SalesOutcome | null;
  dealValue: number | null;
  /** Set when the call's recording was deleted or erased (0610); getSession returns it. It takes no recording again. */
  audioRemovedAt?: string | null;
  // Present when a recording was saved (getSession returns it). Used to offer the
  // re-transcribe-from-storage recovery when the transcript is empty.
  audioAssetUrl: string | null;
};

type Strength = { point: string; example: string };
type Growth = { opportunity: string; nextStep: string };
type Review = {
  hasSignal: boolean;
  strengths: Strength[];
  growthAreas: Growth[];
  closing?: string;
};

/**
 * One session's page, rendered by TWO separate modules (founder 2026-11-22: Remote Sales completely separate from Sales
 * Coach; Remote Sales owns every phone and video call). Sales Coach (/dashboard/sales-coach/[id]) shows in-person
 * sessions; Remote Sales (/dashboard/remote-sales/calls/[id]) shows phone and video calls. A session opened in the
 * other module's page is sent to its own. The door debrief (After-Pitch) belongs to Sales Coach only.
 */
export type SessionModule = "sales_coach" | "remote_sales";
const homeOf = (m: SessionModule, id: string) => (m === "remote_sales" ? `/dashboard/remote-sales/calls/${id}` : `/dashboard/sales-coach/${id}`);

/** How long a call dialed from EloState waits for its recording before the page offers an upload. */
const DIALED_WAIT_MS = 5 * 60_000;
/** The review route's maxDuration (src/app/api/coach/sales-session/review/route.ts). */
const REVIEW_MAX_S = 300;
const REVIEW_LOST_NONE = "The server did not answer, and no new review was saved. Generate it again when you are ready.";
const REVIEW_LOST_UNREAD =
  "The server did not answer, so the review may have been written. Use Try again to read it before generating another, so it is not written twice.";
const REVIEW_LOST_RUNNING =
  "The server has not answered yet, so the review may still be being written. Use Check again in a minute to read it before generating another, so it is not written twice.";
const REVIEW_LOST_NEW = "The review the server wrote is shown below.";
/** The platform stopped the review's run (504/408): held until the server lets go of it (review round 48). */
export const REVIEW_STOPPED = stoppedRunLine("The review", "generating another stays off");
/**
 * A stopped review is kept in this tab per call (review round 49), so a reload inside its hold keeps Generate off
 * instead of pressing into the server's claim. Only a stopped run is kept: it saved nothing, so the review the page
 * reads on mount is the one to judge against. A run that may still be going is not kept: after a reload its review
 * shows when it lands, and a press meanwhile gets the route's true "still being worked on".
 */
const REVIEW_HOLD_SCOPE = "session-review";

/**
 * The coach's read of a call's why, whose answer was lost (sweep 2026-12-26). The read is saved once per outcome, so it
 * is read back: one saved since the press is shown. Until then, and until the route's time is up since the press, every
 * "Get the coach's read" is held behind a read-only Check again; after that, a read that worked and showed none frees
 * it as "Get the coach's read again anyway". A second press while one is reading is the route's 409 `building`, held
 * the same way. WHY_MAX_S is the why route's maxDuration.
 */
export const WHY_MAX_S = 60;
export const WHY_RUNNING = "The coach's read has not come back yet and may still be being written, so it can't be asked for again until it is saved or its time is up.";
/** The platform stopped the run (504/408): held until the server lets go of it (review round 48). */
export const WHY_STOPPED = stoppedRunLine("The coach's read", "it can't be asked for again");
export const WHY_UNREAD = "Couldn't check whether the coach's read was saved, so it can't be asked for again yet. Use Try again to read it.";
export const WHY_FREED = "No coach's read was saved since you asked, so you can ask for it again.";

/** The prep route's maxDuration (src/app/api/coach/sales-session/[id]/prep/route.ts). */
const PREP_MAX_S = 60;
/** The prep-qa route's maxDuration (src/app/api/coach/sales-session/[id]/prep-qa/route.ts). */
const PREP_QA_MAX_S = 60;
const PREP_QA_WHAT = "The coach's answer";
const PREP_WHAT = "The prep";

export function SessionDetailView({ module }: { module: SessionModule }) {
  const params = useParams<{ id: string }>();
  const id = params.id;
  const router = useRouter();
  // Experience dial. Standard = the founder's simplified flow (spec 2026-07-15):
  // when the recording ends, the After-Pitch Summary IS the post-call screen — it
  // "comes up" with a single Start Next Door, nothing else. Expert keeps today's
  // full post-call surface (Prep / Generate review / outcome / why / transcript…),
  // untouched.
  const { isStandard } = useExperienceMode();
  const [session, setSession] = useState<Session | null>(null);
  const [transcript, setTranscript] = useState<Segment[]>([]);
  const [review, setReview] = useState<Review | null>(null);
  const [partFailed, setPartFailed] = useState({ review: false, summary: false, why: false });
  const [summary, setSummary] = useState<string | null>(null);
  // Remote Sales Macro Mode (0303): a finished phone/video call shows the player and three tabs only. "Show the full
  // call page" opens everything for this visit without turning Macro Mode off — never a one-way door.
  const { enabled: remoteMacro } = useRemoteMacroMode();
  // Founder edits 2026-11-30 (MACRO-MODE-SPEC "Founder edits", E1/E2): in Macro Mode the call page carries no access
  // panels, and a LIVE call shows only what the call needs — no transcript, tracker chips or Prep me.
  const macroOn = module === "remote_sales" && remoteMacro === true;
  // The live-call trims are for the rep running the call (the PDF's "simplified during the call"); a manager watching a
  // rep's live call keeps the transcript and chips (review 2026-12-01).
  const viewerId = useCurrentUserId();
  const [fullView, setFullView] = useState(false);
  // Coaching vs Action (founder revision 2026-12-13): a finished phone/video call in Coaching shows what the founder kept
  // in the "Coaching mode edits" (2026-12-18) — player, feedback request, summary, share with a colleague, transcript,
  // Pitch Score, comments; every other tool sits in "More tools for this call", collapsed (see coachingView below).
  // Was reps-only with managers unchanged; since 2026-12-16 Coaching is the same for every role.
  const [pivot, setPivot] = useState<PivotMoment | null>(null);
  const [moments, setMoments] = useState<SalesMoment[]>([]);
  const [intel, setIntel] = useState<SalesIntel | null>(null);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Phase 4 (founder 2026-08-01): finishing a session REQUIRES naming it before the After-Pitch opens.
  // The gate is shown on any finish path (recording complete OR manual End session); it can't be skipped.
  const [namingOpen, setNamingOpen] = useState(false);
  const [sessionName, setSessionName] = useState("");
  const [namingError, setNamingError] = useState<string | null>(null);
  const [namingBusy, setNamingBusy] = useState(false);

  // Guard against a stale-response race on rapid session navigation (A→B): a slow
  // load for A must not overwrite B's session/review. Stamp + verify still-current.
  // Stamped per LOAD, not per call id (review 2026-12-15): a manager's page reloads the same call at "processing" and
  // again at "scored", and an id stamp let the slower earlier answer land last and put back an empty summary.
  const beginLoad = useLatestOnly();
  // Why the call itself could not be shown: "missing" (404: gone, or not visible to this viewer) or "failed".
  const [loadFailed, setLoadFailed] = useState<null | "missing" | "failed">(null);
  // RSS Phase 2: the call panel registers its player's seek here, so the transcript and tracker chips can play
  // from a moment without owning the player. Null when there is no player (door sessions, no recording).
  const seekRef = useRef<((seconds: number) => void) | null>(null);
  const registerSeek = useCallback((fn: ((seconds: number) => void) | null) => {
    seekRef.current = fn;
  }, []);
  const seekTo = useCallback((seconds: number) => seekRef.current?.(seconds), []);
  const load = useCallback(async () => {
    const isLatest = beginLoad();
    try {
      const [sRes, rRes, sumRes, wRes] = await Promise.all([
        fetch(`/api/coach/sales-session/${id}`).catch(() => null),
        fetch(`/api/coach/sales-session/review?sessionId=${id}`).catch(() => null),
        fetch(`/api/coach/sales-session/${id}/summarize`).catch(() => null),
        fetch(`/api/coach/sales-session/${id}/why`).catch(() => null),
      ]);
      if (!isLatest()) return; // superseded by a newer load
      if (sRes && sRes.ok) {
        const d = await sRes.json();
        if (!isLatest()) return;
        setSession(d.session);
        setTranscript(d.transcript ?? []);
        setLoadFailed(null);
        setError(null);
      } else {
        setLoadFailed(sRes && sRes.status === 404 ? "missing" : "failed");
        setError("Couldn't load the session.");
      }
      // A failed read of a part is NOT "this call has none" (2026-11-23 sweep): with the review unread the button said
      // "Generate growth review" (a paid run) over a review that existed; with the rep's read unread the composer let
      // them append a second, permanent one. Each part remembers its own failure.
      setPartFailed({ review: !(rRes && rRes.ok), summary: !(sumRes && sumRes.ok), why: !(wRes && wRes.ok) });
      if (rRes && rRes.ok) {
        const rj = await rRes.json();
        if (!isLatest()) return;
        setReview(rj.review);
        // A stopped review kept from before a reload (review round 49): held again, judged against the review read now.
        const kept = reviewLostRef.current ? null : readHold(REVIEW_HOLD_SCOPE, id);
        if (kept) {
          const keptRun = runOfHold(kept);
          reviewLostRef.current = { before: rj.review ?? null, run: keptRun };
          setReviewTimedOut(lostRunEndsAt(keptRun));
          setReviewBusy(null);
          setReviewRunning(true);
        }
      }
      if (sumRes && sumRes.ok) {
        const sj = await sumRes.json();
        if (!isLatest()) return;
        setSummary(sj.summary ?? null);
        setPivot((sj.pivot as PivotMoment | null) ?? null);
        setMoments(Array.isArray(sj.moments) ? (sj.moments as SalesMoment[]) : []);
        setIntel((sj.intel as SalesIntel | null) ?? null);
      }
      if (wRes && wRes.ok) {
        const w = await wRes.json();
        if (!isLatest()) return;
        setRepHypothesis(w.repHypothesis ?? null);
        setSystemWhy(w.systemWhy ?? null);
      }
    } finally {
      if (isLatest()) setLoading(false);
    }
  }, [id, beginLoad]);

  useEffect(() => {
    void load();
  }, [load]);

  // Dial from EloState (D13): the Call panel opens this page with ?dialed=1 as the call ends, a few seconds before
  // Telnyx delivers the recording. Until its transcript lands, the page says so and checks the call every 10 seconds,
  // instead of offering an upload that would add a second transcript to the same call. After 5 minutes it stops
  // waiting and offers the upload, saying why.
  const [dialed, setDialed] = useState(false);
  const [dialWaitOver, setDialWaitOver] = useState(false);
  // The recording can land before its transcript (a long call is read by the recovery job, not the webhook).
  const [dialedAudioSaved, setDialedAudioSaved] = useState(false);
  useEffect(() => {
    setDialed(new URLSearchParams(window.location.search).get("dialed") === "1");
  }, [id]);
  const waitingForDialed = dialed && !dialWaitOver && transcript.length === 0;
  useEffect(() => {
    if (!waitingForDialed) return;
    const started = Date.now();
    const t = setInterval(() => {
      if (Date.now() - started > DIALED_WAIT_MS) {
        setDialWaitOver(true);
        return;
      }
      fetchJson<{ transcript?: unknown[]; session?: { audioAssetUrl?: string | null } }>(`/api/coach/sales-session/${id}`)
        .then((d) => {
          if ((d.transcript?.length ?? 0) > 0) void load();
          else if (d.session?.audioAssetUrl) setDialedAudioSaved(true);
        })
        // A failed check is not "no recording": keep waiting, and the timeout still offers the upload.
        .catch(() => undefined);
    }, 10_000);
    return () => clearInterval(t);
  }, [waitingForDialed, id, load]);

  // A manager (anyone but the call's rep) watching a call as it ends and processes: when its stage moves (live →
  // processing → scored), reload the call and remount the page's parts, each of which loads once (pre-Zoom review
  // 2026-12-01: the page kept saying "appears once scored" until a manual refresh). Never for the rep's own page —
  // their flow is driven by Stop and naming, and a remount there would drop the naming step.
  const watcher = !!viewerId && !!session && viewerId !== session.agentId;
  const [stageNonce, setStageNonce] = useState(0);
  const refreshOnStage = useCallback(() => {
    void load();
    setStageNonce((n) => n + 1);
  }, [load]);
  // C-CI-34: Listen is offered to a watcher of a live remote call, and once shown it stays mounted — outside the
  // content the stage change remounts, and in the same place whichever layout the ended call then takes — so the
  // call's last seconds play out and its closing sentence shows (cross-exam round 65: the stage change unmounted it).
  const liveListenable = !loading && !!session && watcher && session.status === "active" && isRemoteContext(session.context);
  const [listenKept, setListenKept] = useState(false);
  useEffect(() => setListenKept(false), [id]);
  useEffect(() => {
    if (liveListenable) setListenKept(true);
  }, [liveListenable]);
  const listenSlot =
    liveListenable || listenKept ? (
      <div className="px-4 pt-4 max-w-md mx-auto w-full empty:hidden">
        <LiveListen sessionId={id} live={liveListenable} />
      </div>
    ) : null;

  // Reset the local composer/draft state on session switch. TODAY each session is its own route
  // mount (nav never goes session→session while this page stays mounted), so this can't bite — but
  // `whyDraft` POSTs an APPEND-ONLY §3.1 event (submitWhy → /why). If a session→session control is
  // ever added (a next/prev arrow, a "next session" link) while the page is mounted, an unreset
  // whyDraft would submit rep A's hypothesis as an IMMUTABLE event on session B — unrecoverable.
  // This is the C.A.R.E draft-bleed class (2026-07-24); the structural floor makes it impossible up
  // front rather than waiting for the nav change to surface it. `load` (keyed on [id]) re-fetches the
  // server-derived state; this only clears local typed/derived buffers, mirroring a fresh mount.
  useEffect(() => {
    setWhyDraft("");
    setPrep(null);
    setPrepQuestion("");
    setPrepAnswer(null);
    setError(null);
    // Phase 4 (2026-08-01) — the required naming buffer is per-session too: close the modal + clear the typed
    // name on a session switch, so a half-typed name for session A can't ride a future session→session nav into
    // B's naming PATCH (same append-only-write-to-wrong-item risk as whyDraft above). Latent today (route
    // remount), floored here so it stays impossible if a session→session control is ever added.
    setNamingOpen(false);
    setSessionName("");
    setNamingError(null);
    // Reset the in-flight flag too: if a session→session control ever switches away mid-save, an unreset
    // namingBusy would ride into the next session and render Save permanently "Saving…"/disabled — and the
    // modal has no escape hatch, so that's a hard trap. A freshly-mounted session is never mid-save, so
    // clearing it here is always correct. (Found by the 2026-08-01 adversarial naming-gate audit.)
    setNamingBusy(false);
  }, [id]);

  // Standard (the rep's simplified flow): once a session is no longer active, the
  // After-Pitch Summary IS the post-call screen — for ANY view of an ended/reviewed
  // session, not only at the moment of ending. The dense summary / timeline / pivot
  // page is the Expert / manager surface. Founder 2026-07-29: on the user's side the
  // post-session pivot should land on the After-Pitch Summary, not the manager
  // dashboard. router.replace so Back doesn't bounce the rep back into the page we
  // just sent them out of. Expert (manager) stays on the full session page.
  // Each module shows only its own calls: a phone/video call belongs to Remote Sales, an in-person one to Sales Coach.
  const owner: SessionModule | null = session ? (isRemoteContext(session.context) ? "remote_sales" : "sales_coach") : null;
  // A Remote-Sales-only account cannot open Sales Coach: moving an in-person call there is redirected straight back,
  // forever (C1, 2026-12-24). It stays here and is told why instead.
  const confined = useRemoteConfined();
  const stranded = module === "remote_sales" && owner === "sales_coach" && confined;
  useEffect(() => {
    // Keep the query (?t= jump-to-moment from search, library and evidence links) across the move.
    if (owner && owner !== module && !stranded) router.replace(homeOf(owner, id) + window.location.search);
  }, [owner, module, id, router, stranded]);

  useEffect(() => {
    // The After-Pitch door debrief is Sales Coach's post-call screen; a remote call stays on its own page.
    if (module === "sales_coach" && owner === "sales_coach" && isStandard && session && session.status !== "active") {
      router.replace(`/dashboard/sales-coach/${id}/after-pitch`);
    }
  }, [module, owner, isStandard, session, id, router]);

  // useRef latch (same append-only double-write class as submitWhy): the button-triggered generateReview
  // guarded only with `generating` (useState), so a fast double-click can POST twice before the re-render —
  // and /review inserts an append-only event per run. Synchronous latch before the first await, released in
  // finally (a deliberate re-run after completion is still allowed).
  const reviewSubmitRef = useRef(false);
  // A review is a paid AI run that is saved. When its answer is lost, the saved review is read before another run is
  // offered: a review that differs from the one on screen before the press is shown; a failed read holds the button
  // behind the review's own Try again (sweep 2026-12-25). A read that shows nothing new before the route's maxDuration
  // has passed holds it behind Check again instead, because the review may still be being written (review round 41).
  // `busy`: another press's review is still being written (review round 43). This press paid for nothing; the route's
  // sentence shows with a Check again that only reads, since generating again would pay twice once that review landed.
  const reviewLostRef = useRef<{ before: Review | null; run: LostRun; busy?: string } | null>(null);
  const [reviewRunning, setReviewRunning] = useState(false);
  // The platform stopped this press's review (504/408): its line says so, not "may still be being written" (review round 48).
  // Holds when the hold ends (review round 49), so the line can say when Generate comes back; false when not stopped.
  const [reviewTimedOut, setReviewTimedOut] = useState<number | false>(false);
  const [reviewBusy, setReviewBusy] = useState<string | null>(null);
  const [reviewNote, setReviewNote] = useState<string | null>(null);
  const generateReview = async () => {
    if (reviewSubmitRef.current) return;
    reviewSubmitRef.current = true;
    setGenerating(true);
    setError(null);
    setReviewNote(null);
    const before = review;
    const run = startLostRun(REVIEW_MAX_S);
    try {
      const res = await sendJson("/api/coach/sales-session/review", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId: id }),
      });
      const written = (res.j as { review?: Review | null } | null)?.review;
      if (res.ok && written) {
        setReview(written);
        return;
      }
      const busy = busyRunSentence(res.status, res.j);
      if (busy) {
        reviewLostRef.current = { before, run, busy };
        setReviewTimedOut(false);
        setReviewBusy(busy);
        setReviewRunning(true);
        return;
      }
      if (!res.unknown && !res.ok) {
        setError(typeof res.j?.error === "string" ? res.j.error : "The review couldn't be written. Try again in a moment.");
        return;
      }
      // No answer, a gateway page or timeout, or an answer cut off: it may have been written, or may still be being
      // written. The review on screen stays while it is read back.
      // A 504/408 is held until the review's run claim goes stale: markLost lengthens its window (review round 48).
      reviewLostRef.current = { before, run: markLost(run, res.status) };
      setReviewTimedOut(reviewLostRef.current.run.timedOut ? lostRunEndsAt(reviewLostRef.current.run) : false);
      if (reviewLostRef.current.run.timedOut) keepRun(REVIEW_HOLD_SCOPE, id, reviewLostRef.current.run);
      settleLostReview(await readReviewBack());
    } finally {
      setGenerating(false);
      reviewSubmitRef.current = false;
    }
  };
  // Key-sorted (review round 41): the saved review comes back from jsonb with its keys reordered.
  const reviewKey = (r: Review | null | undefined) =>
    r ? stableKey([r.strengths ?? [], r.growthAreas ?? [], r.closing ?? null]) : "";
  const readReviewBack = async (): Promise<LostRead> => {
    const before = reviewLostRef.current?.before ?? null;
    try {
      const r = await fetch(`/api/coach/sales-session/review?sessionId=${id}`);
      if (!r.ok) throw new Error(String(r.status));
      const got = ((await r.json()) as { review?: Review | null }).review ?? null;
      setPartFailed((p) => ({ ...p, review: false }));
      if (got && reviewKey(got) !== reviewKey(before)) {
        setReview(got);
        return "new";
      }
      return "none";
    } catch {
      setPartFailed((p) => ({ ...p, review: true }));
      return "failed";
    }
  };
  // One read of a lost review, said plainly, replacing whatever the last read said (review round 41: after a failed
  // read, the review's own Try again showed the review or nothing while the page still said "may have been written").
  const settleLostReview = (seen: LostRead) => {
    const v = lostVerdict(seen, reviewLostRef.current?.run ?? null);
    const busy = reviewLostRef.current?.busy ?? null;
    setReviewRunning(v === "running");
    if (v === "new" || v === "none") {
      reviewLostRef.current = null;
      keepRun(REVIEW_HOLD_SCOPE, id, null);
    }
    setReviewBusy(v === "new" || v === "none" ? null : busy);
    setReviewNote(v === "new" ? (busy ? null : REVIEW_LOST_NEW) : null);
    setError(v === "none" ? (busy ? BUSY_RUN_NONE : REVIEW_LOST_NONE) : v === "failed" ? (busy ? BUSY_RUN_UNREAD : REVIEW_LOST_UNREAD) : null);
  };
  const checkLostReview = async () => {
    settleLostReview(await readReviewBack());
  };

  // Phase 4 (founder 2026-08-01): finishing a session opens a REQUIRED naming gate — the rep must name the
  // session before it ends and the After-Pitch opens. Every finish path routes through here (the manual
  // "End session" button AND recording-complete), so no session reaches After-Pitch unnamed. Pre-fills any
  // existing name so a re-finish just confirms it.
  const openNaming = () => {
    setSessionName(session?.clientLabel ?? "");
    setNamingError(null);
    setNamingOpen(true);
  };

  // Submit the required name → end the session WITH the name in ONE PATCH → land on After-Pitch. The name is
  // mandatory (the modal has no skip/close and Save is disabled until it's non-empty). Ending + naming
  // together is safe + idempotent: the 0070 trigger stamps ended_at once on the active→ended transition and
  // never re-stamps, so a re-finish keeps the real end time; clientLabel becomes the session's name wherever
  // it's listed. On error we keep the modal open with the message rather than trapping the rep half-ended.
  const submitNameAndFinish = async () => {
    const name = sessionName.trim();
    if (name.length < 1) {
      setNamingError("Give this session a name to continue.");
      return;
    }
    // Re-entrancy guard: don't fire a second PATCH if one is already in flight. In practice LoadingButton
    // disables on re-render, but every other Sales Coach mutation guards explicitly rather than trusting
    // render timing — match that so a fast double-submit can't slip a duplicate end-and-name through.
    if (namingBusy) return;
    setNamingBusy(true);
    setNamingError(null);
    try {
      const res = await fetch(`/api/coach/sales-session/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "ended", clientLabel: name }),
      });
      if (!res.ok) {
        const data = namingSignedOut(res.status, await res.json().catch(() => null));
        setNamingError(data?.error ?? "Couldn't save the name — try again.");
        return;
      }
      setNamingOpen(false);
      // Sales Coach: After-Pitch generates from the labeled transcript; the session is now ended + named.
      // Remote Sales: stay on the call page, which now shows the ended call as it is processed.
      if (module === "sales_coach") router.push(`/dashboard/sales-coach/${id}/after-pitch`);
      else void load();
    } catch {
      setNamingError("Couldn't reach the server — try again.");
    } finally {
      setNamingBusy(false);
    }
  };

  // Step 3 — pre-knock prep. A short briefing from the session's captured
  // offer/approach + the corpus. On-demand, not stored (momentary prep).
  const [prep, setPrep] = useState<{
    hasContent: boolean;
    opening: string;
    likelyObjections: { objection: string; reframe: string }[];
    keyValue: string;
    failed: boolean;
  } | null>(null);
  const [prepping, setPrepping] = useState(false);
  // The prep is a paid run that is never stored (sweep 2026-12-26): an answer that was lost, or the route's busy answer,
  // holds Prep me until that run has had time to finish, so one press pays for one prep.
  const prepRun = usePaidRunHold(PREP_MAX_S, `session-prep:${id}`);
  const prepHold = prepRun.holds.prep;
  const getPrep = async () => {
    setPrepping(true);
    setError(null);
    try {
      const out = await prepRun.send<{ prep?: typeof prep; error?: string }>("prep", () =>
        fetch(`/api/coach/sales-session/${id}/prep`, { method: "POST" }));
      if (out.kind === "held" || out.kind === "skipped") return;
      if (out.kind === "refused") return setError(out.body?.error ?? "Couldn't build the prep.");
      setPrep(out.body.prep ?? null);
    } finally {
      setPrepping(false);
    }
  };

  // Prep Time (build 2) — the rep asks the coach a free-form question before
  // the call (advice, or "what am I selling?"), answered from the product +
  // methodology corpus. §3.3 — on-demand, the rep asked.
  const [prepQuestion, setPrepQuestion] = useState("");
  const [prepAnswer, setPrepAnswer] = useState<{
    answer: string;
    hasAnswer: boolean;
    failed: boolean;
  } | null>(null);
  const [prepQABusy, setPrepQABusy] = useState(false);
  // The answer is a paid run that is never stored (sweep 2026-12-26): an answer that was lost, or the route's busy
  // answer, holds Ask for that question until that run has had time to finish, so one press pays for one answer.
  const prepQaRun = usePaidRunHold(PREP_QA_MAX_S, `session-prep-qa:${id}`);
  const [prepQaRefusal, setPrepQaRefusal] = useState<string | null>(null);
  const prepQaKey = `qa:${prepQuestion.trim()}`;
  const prepQaHold = prepQaRun.holds[prepQaKey];
  const askCoach = async () => {
    const q = prepQuestion.trim();
    if (q.length < 2 || prepQaRun.held(`qa:${q}`)) return;
    setPrepQABusy(true);
    setPrepAnswer(null);
    setPrepQaRefusal(null);
    try {
      const out = await prepQaRun.send<{ result?: { answer: string; hasAnswer: boolean; failed: boolean }; error?: string }>(`qa:${q}`, () =>
        fetch(`/api/coach/sales-session/${id}/prep-qa`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ question: q }),
        }));
      if (out.kind === "held" || out.kind === "skipped") return;
      if (out.kind === "refused") return setPrepQaRefusal(out.body?.error ?? "Couldn't answer right now. Try again.");
      setPrepAnswer(out.body.result ?? { answer: "", hasAnswer: false, failed: true });
    } finally {
      setPrepQABusy(false);
    }
  };

  // Phase 2 — record the OUTCOME (the downstream consequence, §3.5). Append-
  // only server-side; re-recording is a correction, not a rewrite of history.
  const [savingOutcome, setSavingOutcome] = useState<SalesOutcome | null>(null);
  const [dealDraft, setDealDraft] = useState("");
  const [savingDeal, setSavingDeal] = useState(false);
  // useRef latch (same append-only double-write class as submitWhy/generateReview): /outcome →
  // setSessionOutcome APPENDS an immutable `coach.session_outcome_recorded` §3.1 event per call. setSavingOutcome
  // is useState (disables the button only on the next render), so a fast double-click fires two POSTs → two
  // identical outcome events, skewing any downstream-consequence metric that counts them. recordOutcome is the chokepoint (the
  // outcome buttons AND saveDealValue route through it), so the latch here guards all of them by construction.
  // Released in finally, so a deliberate later re-record (a real correction) still works.
  const outcomeSubmitRef = useRef(false);
  // Try again on a part that failed reads that part alone (2026-12-24 sweep: each line said to refresh the page). Both
  // routes are stored reads; neither runs the AI.
  const reloadSummary = async () => {
    try {
      const r = await fetch(`/api/coach/sales-session/${id}/summarize`);
      if (!r.ok) throw new Error(String(r.status));
      const sj = await r.json();
      setSummary(sj.summary ?? null);
      setPivot((sj.pivot as PivotMoment | null) ?? null);
      setMoments(Array.isArray(sj.moments) ? (sj.moments as SalesMoment[]) : []);
      setIntel((sj.intel as SalesIntel | null) ?? null);
      setPartFailed((p) => ({ ...p, summary: false }));
    } catch {
      setPartFailed((p) => ({ ...p, summary: true }));
    }
  };
  const reloadReview = async () => {
    // A review whose answer was lost is read against the one on screen before the press.
    if (reviewLostRef.current) return checkLostReview();
    try {
      const r = await fetch(`/api/coach/sales-session/review?sessionId=${id}`);
      if (!r.ok) throw new Error(String(r.status));
      const rj = await r.json();
      setReview(rj.review);
      setPartFailed((p) => ({ ...p, review: false }));
    } catch {
      setPartFailed((p) => ({ ...p, review: true }));
    }
  };
  // Re-read the rep's and the coach's why for the call's current outcome (the route serves only reads for it).
  const reloadWhy = async () => {
    setRepHypothesis(null);
    setSystemWhy(null);
    try {
      const r = await fetch(`/api/coach/sales-session/${id}/why`);
      if (!r.ok) throw new Error(String(r.status));
      const w = await r.json();
      setRepHypothesis(w.repHypothesis ?? null);
      setSystemWhy(w.systemWhy ?? null);
      setPartFailed((p) => ({ ...p, why: false }));
    } catch {
      setPartFailed((p) => ({ ...p, why: true }));
    }
  };
  const recordOutcome = async (outcome: SalesOutcome, dealValue?: number | null) => {
    if (outcomeSubmitRef.current) return;
    outcomeSubmitRef.current = true;
    setSavingOutcome(outcome);
    setError(null);
    try {
      const res = await fetch(`/api/coach/sales-session/${id}/outcome`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          outcome,
          ...(dealValue !== undefined ? { dealValue } : {}),
        }),
      });
      if (res.ok) {
        const next = (await res.json()).session as Session | null;
        const changed = !!next && next.outcome !== session?.outcome;
        setSession(next);
        // A corrected outcome needs its own why (review 2026-12-15): the reads shown were written for the old one.
        if (changed) await reloadWhy();
      } else setError("Couldn't record the outcome.");
    } catch {
      setError("Couldn't record the outcome.");
    } finally {
      setSavingOutcome(null);
      outcomeSubmitRef.current = false;
    }
  };
  // Deal value — only meaningful on a 'sold' outcome (Layer-1 KPI, 0205).
  const saveDealValue = async () => {
    const trimmed = dealDraft.trim();
    const parsed = trimmed === "" ? null : Number(trimmed);
    if (parsed !== null && (!Number.isFinite(parsed) || parsed < 0)) {
      setError("Enter a deal value of 0 or more (numbers only).");
      return;
    }
    setSavingDeal(true);
    await recordOutcome("sold", parsed);
    setSavingDeal(false);
  };

  // Phase 3 — the WHY. §3.3 rep-first: the rep's hypothesis is REQUIRED
  // before the System's read is generated. Both are append-only events.
  const [whyDraft, setWhyDraft] = useState("");
  const [repHypothesis, setRepHypothesis] = useState<string | null>(null);
  const [systemWhy, setSystemWhy] = useState<{
    hasSignal: boolean;
    primaryDriver: string;
    evidence: string[];
    repInputReflection: string;
    alternativeRead: string | null;
    failed: boolean;
  } | null>(null);
  const [whyBusy, setWhyBusy] = useState(false);
  // Accepts an explicit hypothesis so a retry / post-reload regeneration can
  // reuse the already-recorded read (F3) without the draft box being present.
  // useRef latch (NOT just whyBusy/useState + a disabled button): setWhyBusy(true) doesn't take effect
  // synchronously, so a fast double-click — or the programmatic hypothesisArg retry racing a click — can call
  // submitWhy twice before the re-render disables the button. The /why route inserts the rep hypothesis
  // UNCONDITIONALLY (append-only, "always"), so a double-fire writes DUPLICATE immutable events. The ref is
  // checked+set synchronously before the first await; released in finally, so a deliberate re-submit (a new
  // hypothesis, after the first completes) is still allowed. (append-only double-write class.)
  const whySubmitRef = useRef(false);
  // The read after a lost or busy ask (sweep 2026-12-26): "new" when it shows a coach's read saved since the press, true
  // when it worked without one, false when it failed. The rep's own read it shows is kept, so the composer is not
  // offered again for a second copy.
  const readWhyBack = useCallback(async (run: LostRun): Promise<boolean | "new"> => {
    try {
      const r = await fetch(`/api/coach/sales-session/${id}/why`, { cache: "no-store" });
      if (!r.ok) return false;
      const w = await r.json();
      if (!w || typeof w !== "object") return false;
      if (w.repHypothesis) setRepHypothesis(w.repHypothesis);
      if (w.systemWhy && madeSincePress(w.systemWhyAt, run.pressedAt)) {
        setSystemWhy(w.systemWhy);
        return "new";
      }
      return true;
    } catch {
      return false;
    }
  }, [id]);
  const whyHold = useHeldRun({ maxDurationS: WHY_MAX_S, freedLine: WHY_FREED, read: readWhyBack, store: { scope: "session-why", key: id } });
  const whyAskLabel = whyHold.freed && !whyHold.held ? "Get the coach's read again anyway" : "Get the coach's read";
  const submitWhy = async (hypothesisArg?: string) => {
    const h = (hypothesisArg ?? whyDraft).trim();
    if (h.length < 3) return;
    if (whySubmitRef.current || whyHold.held) return;
    whySubmitRef.current = true;
    const run = whyHold.start();
    setWhyBusy(true);
    setError(null);
    let res: Response | null = null;
    type Asked = { error?: string; repHypothesis?: string; systemWhy?: typeof systemWhy; building?: boolean };
    let b: Asked | null = null;
    try {
      try {
        res = await fetch(`/api/coach/sales-session/${id}/why`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ hypothesis: h }),
        });
        b = namingSignedOut(res.status, await res.json().catch(() => null)) as Asked | null;
      } catch {
        res = null;
      }
      const busyLine = res ? busyRunSentence(res.status, b) : null;
      if (!res || (res.ok && !b) || (!res.ok && answerMayHaveLanded(res.status, b)) || busyLine) return await whyHold.lose(run, res?.status ?? null, busyLine);
      if (res.ok && b) {
        setRepHypothesis(b.repHypothesis ?? null);
        setSystemWhy(b.systemWhy ?? null);
      } else {
        // "Your answer is saved, but…": show it as saved, so the composer is not offered again for a second copy.
        if (b?.repHypothesis) setRepHypothesis(b.repHypothesis);
        setError(b?.error ?? "Couldn't generate the why.");
      }
    } finally {
      setWhyBusy(false);
      whySubmitRef.current = false;
    }
  };

  if (module === "remote_sales" && remoteMacro === true && !fullView && session && isRemoteContext(session.context) && session.status !== "active") {
    return (
      <>
        <TopBar title={session.clientLabel ?? "Call"} subtitle={`${CONTEXT_LABEL[session.context] ?? "Call"} · Action`} />
        {listenSlot}
        <div key={stageNonce} className="flex-1 overflow-y-auto px-4 py-6 max-w-6xl mx-auto w-full space-y-4 bg-base">
          {/* Founder edits 2026-11-30 (E5): in Macro Mode the calls are listed under Recordings. */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Link href="/dashboard/remote-sales/recordings" className="inline-flex items-center gap-1.5 text-xs text-secondary hover:text-primary">
              <ArrowLeft className="w-3.5 h-3.5" aria-hidden />
              Back to recordings
            </Link>
            {/* Pre-Zoom audit 2026-12-01: in Macro Mode a call starts from Today, so the rep who just ran this one gets a
                direct way to the next (a manager reviewing it doesn't start calls). */}
            {!!viewerId && viewerId === session.agentId && (
              <Link href="/dashboard/remote-sales/today" className="inline-flex items-center rounded-lg bg-brand px-3 py-2 text-xs font-semibold text-black hover:opacity-90">
                Start the next call
              </Link>
            )}
          </div>
          {/* The General Sales Interface PDF's picture: the three tabs on the left, the player and talk lanes on the
              right; on a phone the player comes first. "That's it. Nothing else." (founder 2026-11-25) — stage chips,
              consent, downloads, clips, trims, stats and notes are in the full call page (stage chips only while it's processing), one tap away. */}
          <HiddenCallNotice sessionId={id} />
          {/* Cross-exam round 66: who listened live is on this page too, for the rep to see (the listener is told the rep sees it). */}
          <CallLiveListens sessionId={id} live={false} />
          <CallLiveTips sessionId={id} live={false} isRep={!!viewerId && viewerId === session?.agentId} />
          <StageChips sessionId={id} hideWhenReady onChange={watcher ? refreshOnStage : undefined} />
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,26rem)] lg:items-start">
            <div className="lg:sticky lg:top-4 lg:order-2">
              <RemoteCallPanel key={id} sessionId={id} registerSeek={registerSeek} simple />
              {/* Action Mode edits (2026-12-15): the rep's Meeting Debrief, under the player. */}
              <MeetingDebrief key={`debrief-${id}`} sessionId={id} />
            </div>
            <div className="min-w-0 lg:order-1">
              <MacroCallView key={id} sessionId={id} onFullView={() => setFullView(true)} onSeek={seekTo} />
              {/* Founder edits 2026-11-30 (E2): the transcript comes with the feedback, after the call — not during it. */}
              <div className="mt-4">
                <SessionTranscript sessionId={id} startedAt={audioBaseIso(session.startedAt, session.audioStartedAt)} onSeek={seekTo} speakerNames featureRequests lineComments />
              </div>
            </div>
          </div>
        </div>
      </>
    );
  }

  if (stranded) {
    return (
      <div className="flex-1 overflow-y-auto px-4 py-6 max-w-md mx-auto w-full space-y-4 bg-base">
        <Link href="/dashboard/remote-sales/recordings" className="inline-flex items-center gap-1.5 text-xs text-secondary hover:text-primary">
          <ArrowLeft className="w-3.5 h-3.5" aria-hidden />
          Back to recordings
        </Link>
        <p role="status" className="rounded-xl border border-default bg-surface p-4 text-sm text-secondary">
          This session was recorded in person, so it isn&apos;t part of Remote Sales. Remote Sales holds phone and video calls only.
        </p>
      </div>
    );
  }

  // The live call trimmed for the rep running it (founder edits E2); see macroOn above.
  const macroLiveRep = macroOn && session?.status === "active" && !!viewerId && viewerId === session?.agentId;
  // Coaching mode's call page — every role since 2026-12-16 (the six Coaching tabs are everyone's bar), shaped by the
  // founder's "Coaching mode edits" (2026-12-18): the crossed-out tools are not deleted but sit in one collapsed
  // "More tools for this call" section at the bottom, closed on every visit; comments move to the bottom.
  const coachingView = module === "remote_sales" && remoteMacro === false && !!session && isRemoteContext(session.context) && session.status !== "active";
  const slim = coachingView && !fullView;

  return (
    <>
      <TopBar
        title={session?.clientLabel ?? "Session"}
        subtitle={
          session
            ? `${CONTEXT_LABEL[session.context] ?? "In-person"} · ${session.status}`
            : module === "remote_sales" ? "Remote Sales" : "Live Sales Coach"
        }
      />
      {listenSlot}
      <div key={stageNonce} className="flex-1 overflow-y-auto px-4 py-6 max-w-md mx-auto w-full space-y-5 bg-base">
        {/* Founder edits 2026-12-01 (M1/M2): calls are listed under Recordings; in Macro Mode a call starts from Today. */}
        <Link
          href={module !== "remote_sales" ? "/dashboard/sales-coach/sessions" : macroOn && session?.status === "active" ? "/dashboard/remote-sales/today" : "/dashboard/remote-sales/recordings"}
          className="inline-flex items-center gap-1.5 text-xs text-secondary hover:text-primary"
        >
          <ArrowLeft className="w-3.5 h-3.5" aria-hidden />
          {module !== "remote_sales" ? "Back to sessions" : macroOn && session?.status === "active" ? "Back to Today" : "Back to recordings"}
        </Link>
        {/* 0337 (F33.8): a company phrase hid this call — the database refuses it to anyone but its rep and admins,
            so for them `session` is null here; the notice says why. Renders nothing when the call isn't hidden. */}
        {module === "remote_sales" && <HiddenCallNotice sessionId={id} />}
        {/* Engage plan E6/E10: a call uploaded through the API waits for its rep to pick their voice (and confirm consent). */}
        {module === "remote_sales" && session && isRemoteContext(session.context) && session.status !== "active" && viewerId === session.agentId && (
          <PickYourVoice sessionId={id} onDone={() => void load()} />
        )}
        {/* F6.3 (2026-11-26): the call's own rep can rename it, while it processes or after. */}
        {module === "remote_sales" && session && isRemoteContext(session.context) && viewerId === session.agentId && (
          <RenameCall sessionId={id} label={session.clientLabel ?? null} onRenamed={(l) => setSession((s0) => (s0 ? { ...s0, clientLabel: l } : s0))} />
        )}
        {/* RSS Phase 1: where a phone/video session is in processing (renders nothing for door or meetings). */}
        {session && isRemoteContext(session.context) && <StageChips sessionId={id} onChange={watcher ? refreshOnStage : undefined} />}
        {/* Call category (0367, F10.10): the rep picks one at close; others see it. */}
        {!coachingView && session && isRemoteContext(session.context) && session.status !== "active" && <CallCategoryPicker sessionId={id} />}
        {/* Coaching mode edits PDF (2026-12-20): "Lets move this [the Pitch Score] to the very top". */}
        {coachingView && !loading && session && (
          <PitchScorePanel collapseUnscored sessionId={id} scorable={isSalesCall(session.sessionKind)} rubricOff={session.rubricScored === false} channel={session.context} />
        )}
        {!coachingView && session && isRemoteContext(session.context) && session.status !== "active" && <ConsentStatus sessionId={id} />}
        {/* RSS Phase 2: player, talk-time lanes and the stat strip for a finished phone/video call. In Coaching it sits
            at the bottom, just before the comments (2026-12-20 PDF). */}
        {!coachingView && session && isRemoteContext(session.context) && session.status !== "active" && (
          <RemoteCallPanel key={id} sessionId={id} registerSeek={registerSeek} />
        )}
        {/* RSS Phase 4: the rep asks their manager for feedback on this call (renders only for the call's own rep). */}
        {session && isRemoteContext(session.context) && session.status !== "active" && <FeedbackRequest sessionId={id} />}
        {/* RSS Phase 14a (0415; Gong F16.3): a manager marks feedback given in person; the rep sees it was. */}
        {session && isRemoteContext(session.context) && session.status !== "active" && <FeedbackMark sessionId={id} />}
        {/* RSS Phase 6: callbacks said on the call → Tasks, and the AI's read of the outcome after the rep's own. */}
        {!coachingView && session && isRemoteContext(session.context) && session.status !== "active" && (
          <FollowThroughPanel sessionId={id} onSeek={seekTo} />
        )}
        {/* Brief templates (0364, F13.2): the company's own questions, answered from this call with the lines cited. */}
        {!coachingView && session && isRemoteContext(session.context) && session.status !== "active" && <CustomBriefs sessionId={id} onSeek={seekTo} />}
        {!coachingView && session && isRemoteContext(session.context) && session.status !== "active" && isSalesCall(session.sessionKind) && <TopicSections sessionId={id} onSeek={seekTo} />}
        {/* RSS Phase 10 (0399): share with the customer — switched off until D11; the call's rep and admins only. */}
        {!coachingView && session && isRemoteContext(session.context) && session.status !== "active" && isSalesCall(session.sessionKind) && <ShareWithCustomer sessionId={id} />}
        {/* Manager comments on the call (F9.8). Coach Assessment → Recordings lists in-person calls only since 0301, so
            without this a remote call's feedback request had nowhere to be answered. */}
        {!coachingView && session && isRemoteContext(session.context) && session.status !== "active" && (
          <RemoteCallComments sessionId={id} onSeek={seekTo} />
        )}

        {/* Auto-generated factual conversation summary (distinct from the
            Dissect evaluation, §A11 — facts, not a verdict). The card renders
            when ANY artifact has signal — summary, timeline, or pivot — each is
            generated independently and best-effort, so a failed summary must NOT
            hide the timeline (the hero) or pivot (audit finding 1, §A14/§1.5). */}
        {(summary || moments.length > 0 || pivot || intel || partFailed.summary) && (
          <LearningHint
            as="block"
            category="Sales Coach · Review"
            title="Conversation summary"
            whatItIs="A plain factual recap of what was actually said in the call — the facts of the conversation, not a verdict on how you did."
            why="Before you can judge a call you have to remember it accurately. The summary keeps the facts and the evaluation separate on purpose: this section is the neutral record so the growth review's judgement can't quietly rewrite what happened."
            how="Read it to reload the call in your head before you record an outcome or read the growth review. If it doesn't match your memory, trust the transcript below and re-check."
            principle="Keep the facts of a call separate from the verdict on it — an honest record is what a fair review stands on.">
            <section className="rounded-2xl border border-default bg-surface backdrop-blur-sm p-4">
              <div className="flex items-center gap-1.5 mb-2">
                <FileText className="w-3.5 h-3.5 text-brand" aria-hidden />
                <h2 className="text-sm font-semibold text-primary">
                  Conversation summary
                </h2>
              </div>
              {summary && (
                <p className="text-xs text-secondary leading-relaxed whitespace-pre-wrap">
                  {plainBrief(summary)}
                </p>
              )}
              {!summary && partFailed.summary && <LoadFailedLine onRetry={reloadSummary} className="text-xs text-muted">Couldn&apos;t load the summary.</LoadFailedLine>}
              {/* Founder 2026-07-07: the Pivot Moment + private scores at the END
                  of the conversation summary — same shared component as the
                  Summarize panel (§A13/§A21). The pivot is manager-visible; the
                  scores are owner-only (the component's /summary-scores fetch
                  returns 403 to a manager and renders nothing, §A18). */}
              <PivotAndScores
                key={id}
                sessionId={id}
                pivot={pivot}
                moments={moments}
                intel={intel}
                collapseScores={coachingView}
              />
            </section>
          </LearningHint>
        )}

        {/* Which prospect this call belongs to — in the full view too (2026-11-23); before, only Macro Mode had it. */}
        {!coachingView && !loading && module === "remote_sales" && session && isRemoteContext(session.context) && !macroLiveRep && <CallPipelineLink sessionId={id} />}
        {!coachingView && !loading && module === "remote_sales" && session && isRemoteContext(session.context) && !macroLiveRep && <CallContacts sessionId={id} />}
        {/* Review round 64: who listened live, on the call for its rep to see (and a manager over the rep). */}
        {!loading && session && isRemoteContext(session.context) && <CallLiveListens sessionId={id} live={session.status === "active"} />}
        {/* C-CI-34 (2027-01-02): tips sent to the rep during the live call, on the call for them and their managers. */}
        {!loading && session && isRemoteContext(session.context) && (
          <CallLiveTips sessionId={id} live={session.status === "active"} isRep={!!viewerId && viewerId === session.agentId} />
        )}
        {/* F17.3: a manager turns this call into a practice scenario (drafted by AI, edited, saved linked to the call). */}
        {!coachingView && !loading && module === "remote_sales" && session && isRemoteContext(session.context) && session.status !== "active" && <ScenarioFromCallLink sessionId={id} />}
        {/* F3.8 (0336): company admins give one teammate access to this call; renders nothing for anyone else. */}
        {!coachingView && !loading && module === "remote_sales" && !macroOn && session && isRemoteContext(session.context) && <CallAccessGrants sessionId={id} />}
        {/* RSS Phase 15c (0418; Gong F9.19): the call's rep makes it private (only they and admins see it). */}
        {!coachingView && !loading && module === "remote_sales" && !macroOn && session && isRemoteContext(session.context) && <PrivateCallToggle sessionId={id} />}
        {/* RSS Phase 15b (Gong F9.10): anyone who can open the call shares it with a colleague, with a note. */}
        {!loading && module === "remote_sales" && !macroOn && session && isRemoteContext(session.context) && <ShareWithColleague sessionId={id} repId={session.agentId ?? null} />}
        {/* The rep's notes on the call (0316) — during a live call too, stamped with the moment. */}
        {!coachingView && !loading && module === "remote_sales" && session && isRemoteContext(session.context) && <CallNotes sessionId={id} onSeek={seekTo} />}

        {/* Full transcript (partner meeting 9/2) — collapsible; RLS-gated to the owner or a same-company admin. */}
        {!loading && !macroLiveRep && (
          <SessionTranscript
            sessionId={id}
            {...(session && isRemoteContext(session.context) ? { startedAt: audioBaseIso(session.startedAt, session.audioStartedAt), onSeek: seekTo, speakerNames: true, featureRequests: module === "remote_sales" && isSalesCall(session.sessionKind), lineComments: module === "remote_sales" } : {})}
          />
        )}

        {/* Pitch Score — BESIDE the existing review and scores, never replacing them. The build
            guide is explicit that "the letter grade and skill scores stay as they are; the Pitch
            Score runs beside them." Rendered only for a finished SALES call: an active session has
            no complete recording to grade, and a huddle is not a pitch. */}
        {!coachingView && !loading && session && session.status !== "active" && (
          <PitchScorePanel
            collapseUnscored={false}
            sessionId={id}
            scorable={isSalesCall(session.sessionKind)}
            rubricOff={session.rubricScored === false}
            channel={session.context}
          />
        )}
        {/* RSS Phase 3: keyword tracker hits (phone/video); a chip with a time plays from it via the call panel. */}
        {!coachingView && session && isRemoteContext(session.context) && !macroLiveRep && (
          <TrackerHitChips sessionId={id} onSeek={seekTo} />
        )}
        {coachingView && session && (
          <>
            {/* Coaching mode edits PDF (2026-12-20): the consent line, player and call stats "to the bottom BEFORE
                COMMENTS · Comments will be last" (the processing chips stay at the top, where a call's state is read). */}
            <ConsentStatus sessionId={id} />
            <RemoteCallPanel key={id} sessionId={id} registerSeek={registerSeek} coaching />
            {/* "Move comments to the bottom" (founder edits 2026-12-18). */}
            <RemoteCallComments sessionId={id} onSeek={seekTo} />
            {/* Every crossed-out tool, kept: closed on every visit; opening it also shows the call's actions, Ask the
                coach, outcome, review and live coaching below (the same tools the full page has). */}
            <Collapsible label="More tools for this call" open={fullView} onOpenChange={setFullView}>
              <CallCategoryPicker sessionId={id} />
              <FollowThroughPanel sessionId={id} onSeek={seekTo} />
              <CustomBriefs sessionId={id} onSeek={seekTo} />
              {isSalesCall(session.sessionKind) && <TopicSections sessionId={id} onSeek={seekTo} />}
              {isSalesCall(session.sessionKind) && <ShareWithCustomer sessionId={id} />}
              {!loading && <CallPipelineLink sessionId={id} />}
              {!loading && <CallContacts sessionId={id} />}
              {!loading && <ScenarioFromCallLink sessionId={id} />}
              {!loading && <CallAccessGrants sessionId={id} />}
              {!loading && <PrivateCallToggle sessionId={id} />}
              {!loading && <CallNotes sessionId={id} onSeek={seekTo} />}
              <TrackerHitChips sessionId={id} onSeek={seekTo} />
            </Collapsible>
          </>
        )}

        {loading ? (
          <div className="flex items-center gap-2 text-xs text-muted py-12 justify-center">
            <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden />
            Loading…
          </div>
        ) : !session && loadFailed ? (
          // A call that could not be read is not an empty call (review 2026-12-15): no upload box, no "No transcript
          // yet", no coach tools over a call that may well have a transcript.
          <div role="alert" className="rounded-lg border border-default bg-base p-4 text-sm space-y-2">
            <p className="text-primary font-semibold">
              {loadFailed === "missing" ? "This call isn't available." : "Couldn't load this call."}
            </p>
            <p className="text-xs text-muted">
              {loadFailed === "missing"
                ? "It may have been removed, or it isn't shared with you."
                : "Your connection or the server had a problem. Nothing was changed."}
            </p>
            {loadFailed === "failed" && (
              <button
                type="button"
                onClick={() => {
                  setLoading(true);
                  void load();
                }}
                className="text-xs font-semibold text-brand underline underline-offset-2"
              >
                Try again
              </button>
            )}
          </div>
        ) : (
          <>
            {error && <p role="alert" className="text-xs text-amber-700 dark:text-amber-300">{error}</p>}
            {reviewNote && <p role="status" className="text-xs text-secondary">{reviewNote}</p>}
            {prepHold && !prepping && <p role="status" className="text-xs text-amber-700 dark:text-amber-300">{heldRunLine(prepHold, PREP_WHAT)}</p>}
            {prepRun.freed === "prep" && !prepHold && !prepping && <p role="alert" className="text-xs text-amber-700 dark:text-amber-300">{freedRunLine(PREP_WHAT)}</p>}

            {/* Coaching (slim): the actions, Ask the coach, outcome, review and live coaching are hidden for a rep's finished call. */}
            {!slim && (
            <>
            {/* Actions */}
            <div className="flex items-center gap-2 flex-wrap">
              {/* Step 3 — pre-knock prep. Expert only: spec p4 removes "Prep me"
                  from Standard's live screen (it is content before the call the
                  founder judged as clutter for door-to-door reps). */}
              {!isStandard && !macroLiveRep && (
              <LearningHint
                as="inline-block"
                category="Sales Coach · Session"
                title="Prep me"
                whatItIs="Generates a short pre-call briefing — an opening line, the objections you're likely to hit with reframes, and the one value point to land — built from this session's captured offer/approach and your past calls."
                why="Reps who knock cold repeat the same fumbles; reps who spend thirty seconds orienting first sound like they belong there. The prep exists to get your head in the call before you're in it — not to hand you a script to read."
                how="Tap it before you knock. Read it, internalize the direction, then close the phone and run the call in your own words. Re-prep if the offer or approach changes."
                principle="A direction to prepare you is worth more than a script to recite — the call is still yours to run.">
                <LoadingButton
                  pending={prepping}
                  disabled={Boolean(prepHold)}
                  onClick={() => void getPrep()}
                  icon={<Lightbulb className="w-3.5 h-3.5" aria-hidden />}
                  className="inline-flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg border border-default text-secondary hover:text-primary disabled:opacity-60"
                >
                  {prep ? "Re-prep" : "Prep me"}
                </LoadingButton>
              </LearningHint>
              )}
              {/* Only the call's own rep ends it (pre-Zoom review 2026-12-01): ending opens the required naming step, and
                  a rename is owner-only, so a manager pressing this was trapped in a box they couldn't save or close. */}
              {session?.status === "active" && !!viewerId && viewerId === session.agentId && (
                <LearningHint
                  as="inline-block"
                  category="Sales Coach · Session"
                  title="End session"
                  whatItIs="Marks this live session as ended. It stops the session being 'active' and unlocks the post-call steps — recording the outcome, the why, and the growth review."
                  why="A call that never gets closed out sits half-finished: no outcome logged, no review pulled, no lesson extracted. Ending the session is the gate that turns a live call into something you can learn from."
                  how="Tap it when the conversation is genuinely over. It never interrupts you mid-call — the post-call tools only appear after you've ended, so you're never blocked while the door is still open."
                  principle="Closing the session is what converts a call you had into a call you can improve on.">
                  <button
                    type="button"
                    onClick={openNaming}
                    className="inline-flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg border border-default text-secondary hover:text-primary disabled:opacity-60"
                  >
                    <Square className="w-3 h-3" aria-hidden />
                    End session
                  </button>
                </LearningHint>
              )}
              {/* Generate growth review — Expert only (spec p4). In Standard the
                  review is produced as part of the After-Pitch that comes up when
                  the recording ends, so a separate button is redundant clutter. Sales calls only (review 2026-12-15): the
                route refuses a meeting or huddle, which has its own review. */}
              {!isStandard && (!session || isSalesCall(session.sessionKind)) && (
              <LearningHint
                as="inline-block"
                category="Sales Coach · Review"
                title="Generate growth review"
                whatItIs="Runs the post-call review engine over this session's transcript and returns an honest read: what you did well first, then the specific opportunities to grow with a concrete next step for each."
                why="The review is where learning actually happens — the honest read of what worked and the one thing to fix next. A session without a review is time logged but the lesson never pulled. It needs a transcript, so it stays disabled until there's one."
                how="Run it after each call. If your reviews lag far behind your sessions, the transcripts exist but no one is extracting the growth. Regenerate if the transcript changed."
                principle="A call you don't review is a call you can only repeat, not improve.">
                <LoadingButton
                  pending={generating}
                  onClick={() => void generateReview()}
                  disabled={transcript.length === 0 || partFailed.review || reviewRunning}
                  title={partFailed.review ? "Couldn't check whether this call already has a review. Use Try again first." : undefined}
                  icon={<Sparkles className="w-3.5 h-3.5" aria-hidden />}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#09090B] bg-ember-400 hover:bg-ember-500 disabled:opacity-50 px-3 py-1.5 rounded-lg transition-colors"
                >
                  {review ? "Regenerate growth review" : "Generate growth review"}
                </LoadingButton>
              </LearningHint>
              )}
              {!isStandard && partFailed.review && (!session || isSalesCall(session.sessionKind)) && (
                <LoadFailedLine onRetry={reloadReview} className="self-center text-[11px] text-muted">Couldn&apos;t load this call&apos;s review, so generating one waits until it loads.</LoadFailedLine>
              )}
              {!isStandard && reviewRunning && !partFailed.review && (
                <StillRunningLine onCheck={checkLostReview} className="self-center text-[11px] text-amber-700 dark:text-amber-300">{reviewBusy ?? (reviewTimedOut ? `${REVIEW_STOPPED} ${comesBackSentence(reviewTimedOut)}` : REVIEW_LOST_RUNNING)}</StillRunningLine>
              )}
              {/* After Pitch Summary — the rep's private "between doors" debrief
                  (timeline + private scores + one focus + Start Next Door). L3
                  composition: reachable from the session the moment there's a
                  transcript to summarize. Sales Coach only: it is the door debrief. */}
              {module === "sales_coach" && transcript.length > 0 && (
                <LearningHint
                  as="inline-block"
                  category="Sales Coach · Review"
                  title="After Pitch Summary"
                  whatItIs="Opens your private between-doors debrief for this call: a timeline of the conversation, private self-scores, one focus to carry forward, and a Start Next Door hand-off."
                  why="Door-to-door improvement is won in the ten seconds between doors, not in a report you read that night. This is the fast private reset that keeps you moving while the last call is still fresh — one focus, not ten."
                  how="Open it right after a door, set your one focus, then hit Start Next Door. Keep it private and honest — the scores are for you, not a manager."
                  principle="Reps improve door by door — a tight debrief between them compounds faster than a long one at the end of the day.">
                  <Link
                    href={`/dashboard/sales-coach/${id}/after-pitch`}
                    className="inline-flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg border border-ember-400/40 text-brand hover:bg-ember-400/10 transition-colors"
                  >
                    <LinkProgress />
                    <Target className="w-3.5 h-3.5" aria-hidden />
                    After Pitch Summary
                  </Link>
                </LearningHint>
              )}
            </div>

            {/* Step 3 — pre-knock prep card. §3.3: prepares the rep (opening +
                likely objections + key value), does not script them. Expert only —
                its trigger (Prep me) is gated above; explicit guard for clarity. */}
            {/* Cross-exam round 59: the prep is never stored, so a reload loses it; marked while its card is shown. */}
            {!isStandard && prep && <UnsavedResult shown={prep.hasContent} />}
            {!isStandard && prep &&
              (prep.hasContent ? (
                <LearningHint
                  as="block"
                  category="Sales Coach · Session"
                  title="Before you knock"
                  whatItIs="Your pre-call briefing: an opening to lead with, the objections you're likely to face with a reframe for each, and the one value point to make sure you land."
                  why="Walking in cold is how good reps still lose easy calls — not from bad delivery, from not deciding beforehand how they'd open or answer the obvious pushback. This gives you a direction to prepare against so the call isn't the first time you think about it."
                  how="Read the three parts, then close it and run the call in your own voice. Treat 'If they say…' as sparring practice, not a script — you'll rarely hear the objection worded exactly this way."
                  principle="Prepare a direction, don't memorize a script — the reframe that works is the one that sounds like you.">
                  <section className="rounded-2xl border border-ember-400/25 bg-ember-400/[0.04] shadow-[0_0_34px_-12px_rgba(250,204,21,0.4)] p-4 space-y-3">
                  <div className="flex items-center gap-1.5">
                    <Lightbulb className="w-3.5 h-3.5 text-brand" aria-hidden />
                    <h2 className="text-sm font-semibold text-primary">
                      Before you knock
                    </h2>
                  </div>
                  {prep.opening && (
                    <div>
                      <p className="text-[10px] uppercase tracking-widest text-muted font-bold mb-1">
                        Open with
                      </p>
                      <p className="text-xs text-secondary leading-relaxed">
                        {prep.opening}
                      </p>
                    </div>
                  )}
                  {prep.likelyObjections.length > 0 && (
                    <div>
                      <p className="text-[10px] uppercase tracking-widest text-muted font-bold mb-1">
                        If they say…
                      </p>
                      <ul className="space-y-1.5">
                        {prep.likelyObjections.map((o, i) => (
                          <li key={i} className="text-xs text-secondary leading-relaxed">
                            <span className="text-primary">“{o.objection}”</span> — {o.reframe}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {prep.keyValue && (
                    <div>
                      <p className="text-[10px] uppercase tracking-widest text-muted font-bold mb-1">
                        Land this
                      </p>
                      <p className="text-xs text-secondary leading-relaxed">
                        {prep.keyValue}
                      </p>
                    </div>
                  )}
                  <p className="text-[10px] text-muted pt-1 border-t border-default">
                    A direction to prepare you — not a script. The call is yours.
                  </p>
                  </section>
                </LearningHint>
              ) : prep.failed ? (
                <p role="alert" className="text-xs text-amber-700 dark:text-amber-300">
                  Couldn&apos;t build the prep right now — try again in a moment.
                </p>
              ) : (
                <p className="text-xs text-muted">
                  Not enough to prep from yet — add an offer when you start the
                  session for a sharper briefing.
                </p>
              ))}

            {/* Prep Time (build 2) — ask the coach before the call. §3.3 —
                on-demand help; the rep asked. Grounded in the product details
                (Settings) + methodology; §3.4 — no invented product facts. */}
            {session && (
              <section className="rounded-2xl border border-default bg-surface backdrop-blur-sm p-4 space-y-3">
                <div className="flex items-center gap-1.5">
                  <Lightbulb className="w-3.5 h-3.5 text-brand" aria-hidden />
                  <h2 className="text-sm font-semibold text-primary">
                    Ask the coach
                  </h2>
                </div>
                {/* Spec p4.2: Standard reframes the prompt from "ask for advice or
                    the details of what you're selling" to the rep's own words —
                    "What are you struggling on?" — which invites the real blocker
                    instead of a product-info query. Expert keeps its original copy. */}
                <p className="text-xs text-secondary leading-relaxed">
                  {isStandard
                    ? "What are you struggling on?"
                    : "Ask for advice or the details of what you’re selling."}
                </p>
                <div className="flex items-center gap-2">
                  <LearningHint
                    as="block"
                    category="Sales Coach · Session"
                    title="Your question"
                    whatItIs="The input where you type what you want to ask the coach. Enter submits it; the answer appears below."
                    why="A vague question gets a vague answer. Naming the exact thing you're stuck on — this offer, this objection — is what makes the grounded answer useful instead of generic."
                    how="Be specific: 'how do I reframe it costs too much for a homeowner?' beats 'sales tips'. Press Enter to send."
                    principle="The sharper the question, the more usable the answer.">
                    <input aria-label="Your question"
                      type="text"
                      value={prepQuestion}
                      onChange={(e) => setPrepQuestion(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") void askCoach();
                      }}
                      placeholder="e.g. What am I selling? How do I handle a price objection?"
                      className="flex-1 min-w-0 text-xs bg-base border border-default rounded-lg px-3 py-2 text-primary placeholder:text-muted focus:outline-none focus:border-strong"
                    />
                  </LearningHint>
                  <LearningHint
                    as="inline-block"
                    category="Sales Coach · Session"
                    title="Ask"
                    whatItIs="Sends your question to the coach and returns an answer drawn from your product details and the methodology."
                    why="Stays disabled until you've typed something real, so you can't fire off an empty question. The answer is advice grounded in facts, not a script to read — you still decide what to do with it."
                    how="Tap it once your question is written. If nothing useful comes back, rephrase more specifically and ask again."
                    principle="Grounded advice you can accept or reject keeps the call yours — the coach guides, you decide.">
                    <LoadingButton
                      pending={prepQABusy}
                      onClick={() => void askCoach()}
                      disabled={prepQuestion.trim().length < 2 || !!prepQaHold}
                      icon={<HelpCircle className="w-3.5 h-3.5" aria-hidden />}
                      className="inline-flex items-center gap-1.5 shrink-0 text-xs font-semibold text-[#09090B] bg-ember-400 hover:bg-ember-500 disabled:opacity-50 px-3 py-2 rounded-lg transition-colors"
                    >
                      Ask
                    </LoadingButton>
                  </LearningHint>
                </div>
                {prepQaHold && !prepQABusy && (
                  <p role="status" className="text-[11px] text-amber-700 dark:text-amber-300 pt-1 border-t border-default">
                    {heldRunLine(prepQaHold, PREP_QA_WHAT, "asking this again stays off")}
                  </p>
                )}
                {prepQaRun.freed === prepQaKey && !prepQaHold && !prepQABusy && !prepAnswer && (
                  <p role="alert" className="text-[11px] text-amber-700 dark:text-amber-300 pt-1 border-t border-default">
                    {freedRunLine(PREP_QA_WHAT)}
                  </p>
                )}
                {prepQaRefusal && !prepQABusy && (
                  <p role="alert" className="text-[11px] text-amber-700 dark:text-amber-300 pt-1 border-t border-default">
                    {prepQaRefusal}
                  </p>
                )}
                {/* Cross-exam round 59: the answer is never stored, so a reload loses it; marked while it is shown. */}
                {prepAnswer && <UnsavedResult shown={prepAnswer.hasAnswer && !prepAnswer.failed} />}
                {prepAnswer &&
                  (prepAnswer.failed ? (
                    <p role="alert" className="text-[11px] text-amber-700 dark:text-amber-300 pt-1 border-t border-default">
                      Couldn&apos;t answer right now — try again in a moment.
                    </p>
                  ) : prepAnswer.hasAnswer ? (
                    <p className="text-xs text-secondary leading-relaxed whitespace-pre-wrap pt-2 border-t border-default">
                      {prepAnswer.answer}
                    </p>
                  ) : (
                    <p className="text-[11px] text-muted pt-1 border-t border-default">
                      No answer came back — try rephrasing.
                    </p>
                  ))}
              </section>
            )}

            {/* Phase 2 — outcome + captured details. §1.5.1 L3: once the call
                has ended, recording what happened is the natural next step
                (shown only post-call, never blocking Stop). §3.5: the outcome
                is the consequence the coach measures against — not agreement.
                Expert only: in Standard the outcome is captured on the After-Pitch
                that comes up on end (§3.5 preserved there, not dropped). */}
            {!isStandard && session && session.status !== "active" && (
              <LearningHint
                as="block"
                category="Sales Coach · Outcome"
                title="Call outcome"
                whatItIs="Where you record what actually happened on the call — booked, follow-up, not interested, and so on. Recording is append-only: re-selecting logs a correction, it never erases the earlier read."
                why="This is the single most important thing you can log. The coach measures itself against real results, not against whether its advice sounded good — and it can only do that if you tell it what happened. An unlogged outcome is a call the system can't learn from."
                how="Tap the result the moment the call is over, while it's honest and fresh. Don't skip the ones that stung — the losses are exactly the data that makes the coaching sharper. It only appears after the session ends, so it never blocks you mid-call."
                principle="Log the consequence, not the compliment — what actually works only shows up when you record what actually happened.">
              <section className="rounded-2xl border border-default bg-surface backdrop-blur-sm p-4 space-y-3">
                <h2 className="text-sm font-semibold text-primary">Call outcome</h2>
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
                {/* Deal value — only on a 'sold' outcome (Layer-1 KPI, 0205). Optional. */}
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
                {session.outcome === null && (
                  <p className="text-[11px] text-muted">
                    Not recorded yet — logging the result is what lets your coach
                    measure what actually works, not just what sounded good.
                  </p>
                )}
                {(session.territory || session.approach || session.offer) && (
                  <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-muted pt-2 border-t border-default">
                    {session.territory && (
                      <span>
                        Where: <span className="text-secondary">{session.territory}</span>
                      </span>
                    )}
                    {session.approach && (
                      <span>
                        How: <span className="text-secondary">{session.approach}</span>
                      </span>
                    )}
                    {session.offer && (
                      <span>
                        What: <span className="text-secondary">{session.offer}</span>
                      </span>
                    )}
                  </div>
                )}
              </section>
              </LearningHint>
            )}

            {/* Expert only — the rep-first WHY dialogue is depth the Standard flow
                trades away for momentum (the After-Pitch read carries the lesson). */}
            {/* Phase 3 — the WHY. §3.3: the rep goes FIRST; the coach's read
                is gated behind the rep's and builds on it. Gated on a recorded
                outcome (§3.2/§3.5 — no consequence, no why). */}
            {!isStandard && session && session.outcome && (
              <section className="rounded-2xl border border-default bg-surface backdrop-blur-sm p-4 space-y-3">
                <div className="flex items-center gap-1.5">
                  <HelpCircle className="w-3.5 h-3.5 text-brand" aria-hidden />
                  <h2 className="text-sm font-semibold text-primary">
                    Why this outcome?
                  </h2>
                </div>

                {repHypothesis ? (
                  <div>
                    <p className="text-[10px] uppercase tracking-widest text-muted font-bold mb-1">
                      Your read
                    </p>
                    <p className="text-xs text-secondary leading-relaxed">
                      {repHypothesis}
                    </p>
                  </div>
                ) : partFailed.why ? (
                  <LoadFailedLine onRetry={reloadWhy} className="text-xs text-muted">Couldn&apos;t load your read of this call.</LoadFailedLine>
                ) : (
                  <div className="space-y-2">
                    <p className="text-xs text-secondary leading-relaxed">
                      Before the coach weighs in — what do{" "}
                      <span className="text-primary">you</span> think drove this
                      outcome?
                    </p>
                    <textarea aria-label="Your honest read — even a hunch."
                      value={whyDraft}
                      onChange={(e) => setWhyDraft(e.target.value)}
                      placeholder="Your honest read — even a hunch."
                      rows={2}
                      className="w-full text-xs bg-base border border-default rounded-lg px-3 py-2 text-primary placeholder:text-muted focus:outline-none focus:border-strong resize-none"
                    />
                    <LoadingButton
                      pending={whyBusy}
                      onClick={() => void submitWhy()}
                      disabled={whyDraft.trim().length < 3 || !!whyHold.held}
                      icon={<HelpCircle className="w-3.5 h-3.5" aria-hidden />}
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#09090B] bg-ember-400 hover:bg-ember-500 disabled:opacity-50 px-3 py-1.5 rounded-lg transition-colors"
                    >
                      {whyAskLabel}
                    </LoadingButton>
                  </div>
                )}

                {systemWhy &&
                  (systemWhy.hasSignal ? (
                    <div className="pt-2 border-t border-default space-y-2">
                      <p className="text-[10px] uppercase tracking-widest text-brand font-bold">
                        The coach&apos;s read — a hypothesis
                      </p>
                      <p className="text-xs text-primary leading-relaxed">
                        {systemWhy.primaryDriver}
                      </p>
                      {systemWhy.repInputReflection && (
                        <p className="text-[11px] text-secondary italic leading-relaxed">
                          {systemWhy.repInputReflection}
                        </p>
                      )}
                      {systemWhy.evidence.length > 0 && (
                        <ul className="space-y-1">
                          {systemWhy.evidence.map((e, i) => (
                            <li key={i} className="text-[11px] text-muted leading-relaxed">
                              — {e}
                            </li>
                          ))}
                        </ul>
                      )}
                      {systemWhy.alternativeRead && (
                        <p className="text-[11px] text-secondary leading-relaxed">
                          Or possibly: {systemWhy.alternativeRead}
                        </p>
                      )}
                      <p className="text-[10px] text-muted pt-1">
                        A hypothesis from one call — not a verdict. What actually
                        holds shows up across your sessions over time.
                      </p>
                    </div>
                  ) : systemWhy.failed ? (
                    <div role="alert" className="pt-2 border-t border-default space-y-2">
                      <p className="text-[11px] text-amber-700 dark:text-amber-300">
                        Couldn&apos;t generate the coach&apos;s read right now.
                      </p>
                      <LoadingButton
                        pending={whyBusy}
                        disabled={!!whyHold.held}
                        onClick={() => void submitWhy(repHypothesis ?? undefined)}
                        icon={<HelpCircle className="w-3.5 h-3.5" aria-hidden />}
                        className="inline-flex items-center gap-1.5 text-xs border border-default text-secondary hover:text-primary disabled:opacity-50 px-3 py-1.5 rounded-lg"
                      >
                        Try again
                      </LoadingButton>
                    </div>
                  ) : (
                    <p className="text-[11px] text-muted pt-2 border-t border-default">
                      Not enough in the transcript to read a cause honestly —
                      your own read above is the record.
                    </p>
                  ))}

                {/* Regenerate: a recorded read but no coach read yet (e.g. a
                    reload after a failed/thin generation that wasn't stored). */}
                {repHypothesis && !systemWhy && (
                  <div className="pt-2 border-t border-default">
                    <LoadingButton
                      pending={whyBusy}
                      disabled={!!whyHold.held}
                      onClick={() => void submitWhy(repHypothesis)}
                      icon={<HelpCircle className="w-3.5 h-3.5" aria-hidden />}
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#09090B] bg-ember-400 hover:bg-ember-500 disabled:opacity-50 px-3 py-1.5 rounded-lg"
                    >
                      {whyAskLabel}
                    </LoadingButton>
                  </div>
                )}
                {!whyBusy && whyHold.held && whyHold.held.state === "failed" && (
                  <LoadFailedLine key="why-held-failed" onRetry={whyHold.settle} className="text-[11px] text-amber-700 dark:text-amber-300">{whyHold.held.busy ? BUSY_RUN_UNREAD : WHY_UNREAD}</LoadFailedLine>
                )}
                {!whyBusy && whyHold.held && whyHold.held.state === "running" && (
                  <StillRunningLine key="why-held-running" onCheck={whyHold.settle} className="text-[11px] text-amber-700 dark:text-amber-300">{whyHold.held.busy ?? (whyHold.held.run.timedOut ? `${WHY_STOPPED} ${comesBackSentence(lostRunEndsAt(whyHold.held.run))}` : WHY_RUNNING)}</StillRunningLine>
                )}
                {whyHold.freed && !whyHold.held && !systemWhy && (
                  <p role="status" className="text-[11px] text-amber-700 dark:text-amber-300">{whyHold.freed}</p>
                )}
              </section>
            )}

            {/* Review (strengths first — the tone law). Expert only: in Standard the
                same read is delivered on the After-Pitch ("what you did well" /
                "opportunities to grow"), so a second copy here is redundant. */}
            {!isStandard && review?.hasSignal && (
              <section className="rounded-2xl border border-ember-400/25 bg-ember-400/[0.04] shadow-[0_0_34px_-12px_rgba(250,204,21,0.4)] p-4 space-y-4">
                <h2 className="text-sm font-semibold text-primary">
                  Your growth review
                </h2>
                <div>
                  <div className="flex items-center gap-1.5 mb-2">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden />
                    <h3 className="text-xs uppercase tracking-widest font-bold text-emerald-700 dark:text-emerald-300">
                      What you did well
                    </h3>
                  </div>
                  <ul className="space-y-2">
                    {review.strengths.map((s, i) => (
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
                {review.growthAreas.length > 0 && (
                  <div>
                    <div className="flex items-center gap-1.5 mb-2">
                      <Lightbulb className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" aria-hidden />
                      <h3 className="text-xs uppercase tracking-widest font-bold text-amber-700 dark:text-amber-300">
                        Opportunities to grow
                      </h3>
                    </div>
                    <ul className="space-y-2">
                      {review.growthAreas.map((g, i) => (
                        <li key={i} className="text-xs text-secondary leading-relaxed">
                          <span className="text-primary font-medium">
                            {g.opportunity}
                          </span>
                          <span className="block text-[11px] text-brand mt-0.5">
                            Next step: {g.nextStep}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {review.closing && (
                  <p className="text-xs text-secondary italic border-t border-default pt-3">
                    {review.closing}
                  </p>
                )}
              </section>
            )}
            {review && !review.hasSignal && (
              <p className="text-xs text-muted">
                Not enough of the conversation yet to write an honest review.
              </p>
            )}

            {/* S1b — live coaching during the call. context drives attribution:
                video is mic-only (agent), in-person splits both voices. */}
            {/* A call dialed from EloState is already recorded by the phone line; no second recording over it. */}
            {!waitingForDialed && <LiveCoachingPanel
              key={id}
              sessionId={id}
              context={session?.context}
              // Founder 2026-07-31 (urgent): the moment the live recording's transcript is saved, the
              // After-Pitch must show up. Founder 2026-08-01 (Phase 4): finishing REQUIRES naming — so this
              // opens the required naming gate; submitting it ends the session (populating duration + KPI)
              // AND names it, then lands on After-Pitch. Live-coaching twin of the upload path's onLabeled.
              onRecordingSaved={openNaming}
              onTranscriptArrived={load}
              // Gate the "not recording" banner to active sessions so it can't
              // misfire on an already-ended one (founder 2026-07-26 fix).
              active={session?.status === "active"}
            />}

            </>
            )}
            {/* S1a — upload a recording / phone voice memo → diarize → one-tap label. Founder 2026-08-11:
                available in BOTH modes now ("upload on every session, and even after") — this REVERSES the
                earlier Standard p4/p5 removal ("door-to-door people won't use this"). The door-to-door rep
                who recorded the call on their phone (iPhone Voice Memos / Android) can bring it in right here.
                Founder 2026-07-31/08-01: on label-complete we open the required naming gate → ends the session
                (duration + KPI populate) + names it → lands on After-Pitch.

                Gated to transcript.length === 0: once a transcript EXISTS (live coaching saved one, or a
                prior upload landed), hide the file-pick upload. label-transcript is APPEND-ONLY (§3.1) with
                no already-has-a-transcript guard, so a second upload would double-append a mixed transcript
                onto the exact record the after-pitch review + coaching scores run on (§A18 data-integrity;
                the append-only double-write class). Widening the upload to both modes widened that exposure,
                so it's closed here. The recovery re-transcribe is already within this guard (it only makes
                sense when the transcript is empty), so hasSavedRecording collapses to just the saved pointer. */}
            {waitingForDialed && (
              <p role="status" className="rounded-xl border border-default bg-surface p-3 text-xs text-secondary">
                The call&apos;s recording is on its way from the phone line. It appears here within a minute or two, then
                it is transcribed and scored.
              </p>
            )}
            {dialed && dialWaitOver && transcript.length === 0 && (
              <p role="alert" className="text-[11px] text-amber-300">
                {dialedAudioSaved || session?.audioAssetUrl
                  ? "The recording is saved; its transcript is taking longer than usual. It appears here when it is read, or you can read it again below."
                  : "The recording hasn't arrived from the phone line. If you have it, upload it below."}
              </p>
            )}
            {transcript.length === 0 && !waitingForDialed && (
              <SessionRecordingUpload
                sessionId={id}
                onLabeled={openNaming}
                onTranscriptArrived={load}
                hasSavedRecording={!!session?.audioAssetUrl}
                recordingRemoved={!!session?.audioRemovedAt}
                // The call's own rep confirms consent; a manager uploading for them is not asked for a promise only the rep
                // can make (independent review 2026-11-22: the 403 had blocked manager uploads).
                requireConsent={!!session && isRemoteContext(session.context) && !!viewerId && session.agentId === viewerId}
              />
            )}

            {/* Coach tools + the raw transcript wall stay Expert only (spec p7: a Standard
                door-to-door rep relives the call from the After-Pitch summary + timeline, not the
                raw transcript). The upload above is the one thing lifted out to both modes. */}
            {!isStandard && !slim && (
              <>
            {/* Coach tools on this session: Summarize, Ask coach, Dissect.
                Spawn task + Decision dialogue removed here (founder 2026-07-03).
                key={id} forces a fresh mount when the rep switches sessions — otherwise React preserves the
                component's per-session state (summary/moments/error) across the params-only [id] change, and
                the sessionId-effect refetches WITHOUT resetting it → the previous session's summary shows
                during the refetch (and persists if it fails). Context-switch state-bleed guard. */}
            {/* Sales tools for a sales call only (2026-10-12). The sales list also shows meetings and huddles, and
                their engines now answer 409 (salesOnly.ts), so they get a way to their own review instead of a
                Summarize tab that can only fail. */}
            {!session || isSalesCall(session.sessionKind) ? (
              <SessionCoachTools key={id} sessionId={id} onSeek={session && isRemoteContext(session.context) ? seekTo : undefined} />
            ) : (
              <section className="rounded-lg border border-default bg-base p-4 text-sm">
                <p className="text-muted">
                  This was a {session.sessionKind}, not a sales call, so the sales tools don&apos;t apply.
                </p>
                {/* Meeting Coach is outside a Remote-Sales-only account (0586): the link would only bounce it home. */}
                {!confined && (
                  <Link
                    href={`/dashboard/meeting-coach/${id}/review`}
                    className="mt-2 inline-block text-xs font-semibold text-brand underline underline-offset-2"
                  >
                    Open the {session.sessionKind} review
                  </Link>
                )}
              </section>
            )}

            {/* Transcript */}
            <section>
              <h2 className="text-xs uppercase tracking-widest text-muted font-bold mb-3">
                Transcript
              </h2>
              {transcript.length === 0 ? (
                <p className="text-xs text-muted py-4">
                  No transcript yet. Once live capture is set up (or a transcript
                  is fed to this session), it appears here.
                </p>
              ) : (
                <div className="space-y-2">
                  {transcript.map((seg) => (
                    <div
                      key={seg.id}
                      className={`text-xs leading-relaxed rounded-lg px-3 py-2 border ${
                        seg.speaker === "agent"
                          ? "border-ember-400/20 bg-ember-400/[0.03]"
                          : seg.speaker === "customer"
                            ? "border-default bg-surface"
                            : "border-default bg-transparent"
                      }`}
                    >
                      <span className="text-[10px] uppercase tracking-widest font-bold text-muted">
                        {speakerName(seg.speaker)}
                      </span>
                      <p className="text-secondary mt-0.5">{seg.text}</p>
                    </div>
                  ))}
                </div>
              )}
            </section>
              </>
            )}
          </>
        )}
      </div>

      {/* Phase 4 (founder 2026-08-01): REQUIRED session-naming gate. Shown on any finish (manual End or
          recording-complete). No X, no backdrop-close, Save disabled until non-empty — the rep MUST name the
          session before it ends and the After-Pitch opens, so every session is findable in Sessions and its
          duration/KPI are attributable to a named call. */}
      {namingOpen && (
        <div className="fixed inset-0 z-[85] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          {/* An alert dialog to assistive tech (audit 2026-12-15): it demands an answer, so it stays required — no
              Escape, no backdrop close. */}
          <div role="alertdialog" aria-modal="true" aria-labelledby="name-session-title" className="bg-base border border-default rounded-xl shadow-2xl w-full max-w-md p-5">
            <h2 id="name-session-title" className="text-sm font-semibold text-primary">Name this session</h2>
            <p className="text-[11px] text-muted mt-1 leading-relaxed">
              Give this call a name before your After-Pitch review — so you can find it again in Sessions
              (the customer, the door, or the deal).
            </p>
            <input aria-label="Session name"
              type="text"
              autoFocus
              value={sessionName}
              onChange={(e) => setSessionName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && sessionName.trim() && !namingBusy) void submitNameAndFinish();
              }}
              maxLength={120}
              placeholder="e.g. 123 Oak St — solar quote"
              className="w-full mt-3 bg-surface border border-default rounded-md px-3 py-2 text-sm text-primary placeholder:text-muted focus:outline-none focus:border-strong"
            />
            {namingError && (
              <p role="alert" className="text-xs text-amber-700 dark:text-amber-300 mt-2">
                {namingError}
              </p>
            )}
            <div className="flex justify-end mt-4">
              <LoadingButton
                pending={namingBusy}
                disabled={!sessionName.trim()}
                pendingLabel="Saving…"
                onClick={() => void submitNameAndFinish()}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#09090B] bg-ember-400 hover:bg-ember-500 disabled:opacity-40 px-4 py-2 rounded-lg transition-colors"
              >
                Save &amp; continue
              </LoadingButton>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
