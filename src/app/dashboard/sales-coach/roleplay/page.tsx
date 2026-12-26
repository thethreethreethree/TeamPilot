"use client";

import { PracticeCriteriaCard, type PracticeCriterion } from "@/components/sales-coach/PracticeCriteriaCard";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import TopBar from "@/components/layout/TopBar";
import {
  DeckCard,
  DeckButton,
  DeckGhostButton,
  SectionLabel,
} from "@/components/sales-coach/ui/deck";
import { LearningHint } from "@/components/learning/LearningHint";
import { ROLEPLAY_PRACTICE_LABEL } from "@/lib/coach/labels";
import {
  Target,
  Video,
  DoorOpen,
  Send,
  Loader2,
  CheckCircle2,
  Quote,
  RotateCcw,
  Sparkles,
  ArrowRight,
  Award,
  GraduationCap,
  Phone,
  Mic,
  Volume2,
} from "lucide-react";
import { usePushToTalk } from "@/lib/coach/v5/usePushToTalk";
import { PracticeFollowUp } from "@/components/sales-coach/PracticeFollowUp";
import { InteractionStatsCard } from "@/components/sales-coach/InteractionStatsCard";

/**
 * Sales Coach → Roleplay Practice (founder 2026-07-05; text-first per the
 * 2026-07-06 decision). Setup → chat (AI plays the prospect) → review.
 * Ephemeral by design — practice, not a recorded call (see the API route).
 */

// Type-only import (server-only module erased at build) — the scenario is fetched over HTTP, not imported.
import type { PracticeScenario } from "@/lib/coach/v5/practiceScenario";
import { errorText } from "@/lib/http/errorText";
import { answerMayHaveLanded, sendJson } from "@/lib/http/fetchJson";
import { busyRunSentence, lostRunEndsAt, markLost, startLostRun } from "@/lib/http/lostAnswer";
import { FROM_PITCH_MAX_S } from "@/lib/http/webRunWindows";
import { freedRunLine, heldRunLine, usePaidRunHold } from "@/lib/http/usePaidRunHold";
import { UnsavedResult } from "@/components/system/UnsavedResult";
import { CURATED_VOICES, isCuratedVoiceId } from "@/lib/care/voice/curated-client";

// A review with no answer may have been made (and counted as a practice); another press makes a new one.
const REVIEW_NO_ANSWER =
  "The server did not answer, so the review may have been made. Review again anyway makes a new one, counted as another practice.";
// An assigned practice is scored once, and its score shows with the assignment in Training: the sentence says where to
// look, since pressing again is refused as already scored (supervisor round 34).
const ASSIGNED_REVIEW_NO_ANSWER =
  "The server did not answer, so this practice may have been scored. Its score shows with the assignment in Remote Sales, Training: check there before reviewing it again.";

type Msg = { role: "rep" | "prospect"; text: string; seal?: string };
type Review = {
  summary: string;
  whatWorked: string[];
  toImprove: string[];
  correctLine: { line: string; why: string } | null;
};
// Focus-seeded practice scorecard (founder 2026-08-26). Present only when the roleplay was launched from a Training
// focus (?focus=...) — a plain roleplay never scores.
type Scorecard = { focus: string; applied: boolean; score: number; nextRep: string; criteria?: PracticeCriterion[] };
type Phase = "setup" | "chat" | "review";

/** C-ENAB-19: the three levels (the stored scenario values; "intermediate" is shown as Normal). */
type Difficulty = "easy" | "intermediate" | "advanced";
const DIFFICULTY_LEVELS: { value: Difficulty; label: string; hint: string }[] = [
  { value: "easy", label: "Easy", hint: "Open, one mild objection" },
  { value: "intermediate", label: "Normal", hint: "Realistic pushback" },
  { value: "advanced", label: "Hard", hint: "Busy, several objections" },
];
const isDifficulty = (v: unknown): v is Difficulty => v === "easy" || v === "intermediate" || v === "advanced";

const PERSONAS: { label: string; hint: string }[] = [
  { label: "Skeptical & guarded", hint: "Slow to trust, needs convincing" },
  { label: "Busy & rushed", hint: "Little time, wants it fast" },
  { label: "Price-focused", hint: "Objects on cost and value" },
  { label: "Friendly but non-committal", hint: "Pleasant, won't commit" },
];

const STORAGE_KEY = "sc-roleplay-inprogress";
/** The practice-scenario route's maxDuration (src/app/api/coach/sales-session/practice-scenario/route.ts). */
const SCENARIO_MAX_S = 60;
const SCENARIO_WHAT = "The scenario";
const FROM_PITCH_WHAT = "The practice rebuilt from this pitch";
/** Where a held rebuild is remembered for this tab, so a reload inside its window does not ask, and pay, again. */
const fromPitchHeldKey = (pitchId: string) => `sc-roleplay-from-pitch-held:${pitchId}`;
type FromPitchRun = { state: "held"; busy: boolean; until: number; stopped?: boolean } | { state: "freed" } | { state: "refused"; message: string };

export default function SalesCoachRoleplayPage() {
  const [phase, setPhase] = useState<Phase>("setup");
  const [context, setContext] = useState<"in_person" | "video" | "phone">("in_person");
  // RSS Phase 7: practising an assigned scenario (?assignment=<id>). The server scores it against the scenario's skill
  // and records the attempt; `attempt` carries the pass result back.
  const [assignment, setAssignment] = useState<{ id: string; title: string; passScore: number | null } | null>(null);
  // Gong F17.4 (2026-11-22): a manager tries a scenario before assigning it (?scenario=<id>). Seeded like an
  // assignment, but nothing is recorded against anyone — there is no assignment id, so no attempt is stored.
  const [testRun, setTestRun] = useState<{ id: string; title: string; passScore: number | null } | null>(null);
  // RSS Phase 14c (Gong F17.12): practising a deal's next call (?deal=<id>) — built from the deal when asked, nothing
  // recorded (no assignment id, so no attempt is stored).
  const [dealRun, setDealRun] = useState<{ title: string; hasBrief: boolean; personas: Array<{ label: string; persona: string }>; pick: number } | null>(null);
  const [attempt, setAttempt] = useState<{ passed: boolean | null; passScore: number | null } | null>(null);
  const [persona, setPersona] = useState<string>(
    PERSONAS[0]?.label ?? "Skeptical & guarded"
  );
  const [custom, setCustom] = useState("");
  // C-ENAB-19: how hard the prospect is (Gong AI Trainer levels). A manager's scenario (assigned, or their own test run)
  // sets its own level and it can't be changed here.
  const [difficulty, setDifficulty] = useState<Difficulty>("intermediate");
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  // A review with no answer may have been made, and counted: until another line is added, the button says that a press
  // makes a second one (risk sweep after supervisor round 34, as Send to CRM does). Keyed on the lines reviewed.
  const [reviewMaybeAt, setReviewMaybeAt] = useState<number | null>(null);
  const reviewingRef = useRef(false);
  const [review, setReview] = useState<Review | null>(null);
  const [scorecard, setScorecard] = useState<Scorecard | null>(null);
  // The skill the rep is drilling, carried from the Training tab via ?focus=. When set, the prospect creates moments
  // that test it and the end-review is scored against it. null = an ordinary (unscored) roleplay.
  const [practiceFocus, setPracticeFocus] = useState<string | null>(null);
  // AI-written scenario for the focus (founder 2026-08-27). Fetched when practising a focus; seeds the prospect with a
  // concrete, realistic situation. null = fall back to the plain focus seed.
  const [scenario, setScenario] = useState<PracticeScenario | null>(null);
  const [scenarioLoading, setScenarioLoading] = useState(false);
  // Which focus the AUTO-fetch has already attempted — so a null/error/rate-limited generation doesn't re-trigger the
  // effect forever (the setScenario(null) + loading→false transition would otherwise re-satisfy the old guard). One
  // attempt per focus; "New scenario" is an explicit user refetch that bypasses this latch.
  const scenarioAttemptedRef = useRef<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // A rebuild from a recorded pitch whose answer was lost, that is already running, or that was refused (sweep
  // 2026-12-26): it is said, never dropped silently, and not asked for again inside its window.
  const [fromPitch, setFromPitch] = useState<{ pitchId: string; run: FromPitchRun | null } | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  // Voice practice (0538; D9, founder picker 2026-12-15 "Build, capped"): the rep speaks, the prospect answers in a
  // voice. Offered only when the company's minutes allow it (the route's verdict, voicePractice.ts — never re-derived
  // here). The spoken line becomes an ordinary typed turn, so the review and score are the same as typed practice.
  const [voiceAllowed, setVoiceAllowed] = useState(false);
  const [voiceOn, setVoiceOn] = useState(false);
  const [voiceNote, setVoiceNote] = useState<string | null>(null);
  // C-ENAB-15/21: the prospect's voice, one of the curated voices; null = the company's voice, exactly as before. Kept
  // with the persona in the in-progress copy below. Same one speech call either way, so the choice never changes cost.
  const [prospectVoice, setProspectVoice] = useState<string | null>(null);
  const [hearing, setHearing] = useState(false);
  const playing = useRef<HTMLAudioElement | null>(null);
  useEffect(() => {
    let live = true;
    // A check that fails offers no voice (a spend gate) and says so; typing is unaffected.
    fetch("/api/coach/remote/settings/voice-practice", { cache: "no-store" })
      .then(async (r) => {
        if (!r.ok) throw new Error(String(r.status));
        const j = (await r.json()) as { state?: string };
        if (live) setVoiceAllowed(j.state === "ok");
      })
      .catch(() => live && setVoiceNote("Couldn't check whether voice practice is on. Type your lines."));
    return () => {
      live = false;
      playing.current?.pause();
    };
  }, []);
  /** A voice route refused or failed: say why, and go back to typing (the text turn is never lost). */
  const voiceFailed = async (res: Response) => {
    const b = (await res.json().catch(() => null)) as { error?: string } | null;
    setVoiceNote(b?.error ?? "Voice isn't available right now. Type your lines.");
    if (res.status === 403 || res.status === 429) {
      setVoiceOn(false);
      setVoiceAllowed(false);
    }
  };
  const speak = async (text: string) => {
    try {
      const res = await fetch("/api/coach/sales-session/roleplay/voice/speak", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(prospectVoice ? { text, voiceId: prospectVoice } : { text }) });
      if (!res.ok) return void (await voiceFailed(res));
      const url = URL.createObjectURL(await res.blob());
      playing.current?.pause();
      const a = new Audio(url);
      playing.current = a;
      a.onended = () => URL.revokeObjectURL(url);
      await a.play().catch(() => setVoiceNote("Your browser blocked the prospect's voice. Their reply is shown as text."));
    } catch {
      setVoiceNote("Couldn't voice the prospect. Their reply is shown as text.");
    }
  };

  useEffect(() => {
    scrollRef.current?.scrollTo({
      top: scrollRef.current.scrollHeight,
      behavior: "smooth",
    });
  }, [messages, sending]);

  // In-progress recovery (audit F2, AMD-006 L3): keep the live conversation in
  // sessionStorage so an accidental bottom-tab tap or a reload doesn't destroy
  // the practice. This is transient session recovery, NOT a stored history —
  // it's cleared when the roleplay ends or restarts, so it stays consistent
  // with the deliberate "ephemeral, not persisted" design.
  useEffect(() => {
    try {
      // A fresh "Practice this skill" launch (?focus=) must START CLEAN at setup — never resume a stale in-progress
      // roleplay and graft the new skill onto it (which would score an unrelated conversation against a skill it never
      // practiced). Skip recovery and drop the stale copy so the focus effect below seeds a fresh setup + banner.
      const qs = new URLSearchParams(window.location.search);
      if (qs.get("focus")?.trim() || qs.get("assignment") || qs.get("scenario") || qs.get("deal")) {
        sessionStorage.removeItem(STORAGE_KEY);
        return;
      }
      const raw = sessionStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const s = JSON.parse(raw) as {
        context?: "in_person" | "video" | "phone";
        persona?: string;
        voice?: string;
        custom?: string;
        focus?: string;
        difficulty?: string;
        messages?: Msg[];
      };
      if (Array.isArray(s.messages) && s.messages.length > 0) {
        if (s.context) setContext(s.context);
        if (s.persona) setPersona(s.persona);
        if (isCuratedVoiceId(s.voice)) setProspectVoice(s.voice);
        if (typeof s.custom === "string") setCustom(s.custom);
        if (typeof s.focus === "string" && s.focus) setPracticeFocus(s.focus);
        if (isDifficulty(s.difficulty)) setDifficulty(s.difficulty);
        setMessages(s.messages);
        setPhase("chat");
      }
    } catch {
      /* ignore — recovery is best-effort */
    }
  }, []);

  // RSS Phase 7: seed from an assigned scenario (?assignment=<id>) — persona, situation, channel and the skill. The
  // scenario card shows it; the auto-scenario effect is latched off so it can't overwrite the manager's scenario.
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("assignment");
    if (!id) return;
    fetch(`/api/coach/remote/assignments?id=${encodeURIComponent(id)}`)
      // A failed read goes to the catch below ("Couldn't load…"), never to "isn't assigned to you" (2026-11-23).
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then(
        (j: {
          assignments?: Array<{
            id: string;
            scenario: { title: string; persona: string; situation: string; focus: string; channel: "in_person" | "video" | "phone"; pass_score: number | null; difficulty?: string } | null;
          }>;
        } | null) => {
          const a = j?.assignments?.[0];
          if (!a?.scenario) return setError("That practice isn't assigned to you.");
          const sc = a.scenario;
          scenarioAttemptedRef.current = sc.focus;
          setAssignment({ id: a.id, title: sc.title, passScore: sc.pass_score });
          setContext(sc.channel);
          setPersona(sc.persona);
          setCustom(sc.situation);
          setPracticeFocus(sc.focus);
          if (isDifficulty(sc.difficulty)) setDifficulty(sc.difficulty);
          setScenario({ title: sc.title, persona: sc.persona, situation: sc.situation });
        },
      )
      .catch(() => setError("Couldn't load the assigned practice."));
  }, []);

  // RSS Phase 14c: a practice of a deal's next call (?deal=<id>), from its stage, people and brief — same seeding.
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("deal");
    if (!id) return;
    fetch(`/api/coach/remote/prospects/${encodeURIComponent(id)}/dry-run`, { cache: "no-store" })
      .then(async (r) => {
        const j = (await r.json().catch(() => null)) as { title?: string; persona?: string; situation?: string; focus?: string; hasBrief?: boolean; personas?: Array<{ label: string; persona: string }>; error?: string } | null;
        if (!r.ok || !j?.persona || !j.situation || !j.focus || !j.title) return setError(j?.error ?? "Couldn't build a practice from that deal.");
        scenarioAttemptedRef.current = j.focus;
        setDealRun({ title: j.title, hasBrief: j.hasBrief === true, personas: Array.isArray(j.personas) ? j.personas : [], pick: 0 });
        setContext("phone");
        setPersona(j.persona);
        setCustom(j.situation);
        setPracticeFocus(j.focus);
        setScenario({ title: j.title, persona: j.persona, situation: j.situation });
      })
      .catch(() => setError("Couldn't build a practice from that deal."));
  }, []);

  // F17.4: a manager's test run of a scenario (?scenario=<id>) — the manager-only scenarios list, same seeding.
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("scenario");
    if (!id) return;
    fetch(`/api/coach/remote/scenarios?id=${encodeURIComponent(id)}`)
      // A failed read is not "isn't available to test" (2026-11-23). Asked by id, so an older scenario is found too.
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then(
        (j: {
          scenarios?: Array<{ id: string; title: string; persona: string; situation: string; focus: string; channel: "in_person" | "video" | "phone"; pass_score: number | null; difficulty?: string }>;
        } | null) => {
          const sc = j?.scenarios?.find((s) => s.id === id);
          if (!sc) return setError("That scenario isn't available to test.");
          scenarioAttemptedRef.current = sc.focus;
          setTestRun({ id: sc.id, title: sc.title, passScore: sc.pass_score });
          setContext(sc.channel);
          setPersona(sc.persona);
          setCustom(sc.situation);
          setPracticeFocus(sc.focus);
          if (isDifficulty(sc.difficulty)) setDifficulty(sc.difficulty);
          setScenario({ title: sc.title, persona: sc.persona, situation: sc.situation });
        },
      )
      .catch(() => setError("Couldn't load the scenario."));
  }, []);

  // Focus seed from the Training tab (?focus=...). Read once on mount from the URL (avoids useSearchParams' Suspense
  // requirement in a client page). Sets the skill to drill; a recovered in-progress practice already restored its own
  // focus above, so this only fills a fresh launch.
  useEffect(() => {
    try {
      // Clamp to the route's 600-char limit so an unusually long focus can't 400 every turn (dead-end practice).
      const f = new URLSearchParams(window.location.search).get("focus")?.trim().slice(0, 600);
      if (f) setPracticeFocus((prev) => prev ?? f);
    } catch {
      /* ignore — the seed is optional */
    }
  }, []);

  // Fetch an AI-written scenario for the focus and seed the setup from it. Best-effort: a null scenario (or a failure)
  // leaves the plain focus seed in place, so practice still works.
  // The scenario is a paid run that is never saved (sweep 2026-12-26): a lost answer, or the route's busy answer, holds
  // "New scenario" for that focus until the run has had time to finish, so one press pays for one scenario. The plain
  // focus seed (and any scenario already shown) stays, so practice still works meanwhile.
  const scenarioRun = usePaidRunHold(SCENARIO_MAX_S, "roleplay-scenario");
  const sendScenario = scenarioRun.send;
  const loadScenario = useCallback(async (focus: string) => {
    setScenarioLoading(true);
    try {
      const out = await sendScenario<{ scenario: PracticeScenario | null }>(`scenario:${focus}`, () =>
        fetch("/api/coach/sales-session/practice-scenario", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ focus }),
        }));
      if (out.kind === "held" || out.kind === "skipped") return;
      if (out.kind === "refused") return setScenario(null);
      const sc = out.body?.scenario ?? null;
      setScenario(sc);
      if (sc) {
        if (sc.persona) setPersona(sc.persona);
        if (sc.situation) setCustom(sc.situation);
      }
    } finally {
      setScenarioLoading(false);
    }
  }, [sendScenario]);

  // Auto-generate a scenario ONCE per focus when the setup screen opens (not on "Practice again", which keeps the same
  // scenario). Latched on the ref so a null/error result can't loop the effect; "New scenario" refetches explicitly.
  useEffect(() => {
    if (practiceFocus && phase === "setup" && scenarioAttemptedRef.current !== practiceFocus) {
      scenarioAttemptedRef.current = practiceFocus;
      void loadScenario(practiceFocus);
    }
  }, [practiceFocus, phase, loadScenario]);

  // Role-play FROM a recorded pitch (?pitchId=...): reconstruct THAT customer + objections from the real pitch and
  // seed the setup, plus set the focus to the pitch's weak spot so the end review is SCORED on it. Mirrors the
  // ?focus= seed. Latch scenarioAttemptedRef to the returned focus so the generic auto-scenario effect above does
  // NOT then overwrite the pitch-reconstructed persona/situation with a made-up one.
  // A lost answer (no answer, a 2xx cut off, a gateway's error with no sentence) may mean the rebuild is still running,
  // and the route's 409 busy answer says one is (sweep 2026-12-26). The scenario is never saved and this page asks for it
  // on load, so a reload paid for it again: the hold is remembered for this tab until the route's maxDuration plus the
  // margin has passed since the press, said with a role="status" line, then freed with one role="alert" sentence and a
  // press that asks again. A 2xx cut off says the run ended and is freed at once; a 504 or 408 says the platform stopped
  // it before it let go of its claim, so it is held until that claim goes stale (review round 47).
  const loadFromPitch = useCallback(async (pitchId: string) => {
    setScenarioLoading(true);
    setFromPitch({ pitchId, run: null });
    const run = startLostRun(FROM_PITCH_MAX_S);
    try {
      let res: Response | null = null;
      let d: { scenario?: PracticeScenario | null; focus?: string | null; error?: unknown } | null = null;
      try {
        res = await fetch("/api/coach/sales-session/practice-scenario/from-pitch", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ pitchId }),
        });
        d = await res.json().catch(() => null);
      } catch {
        res = null;
      }
      const busy = res ? busyRunSentence(res.status, d) !== null : false;
      if (!res || (res.ok && !d) || (!res.ok && answerMayHaveLanded(res.status, d)) || busy) {
        const lost = busy ? run : markLost(run, res?.status ?? null);
        if (lost.stopped) return setFromPitch({ pitchId, run: { state: "freed" } });
        // A timeout (504/408) is held until the run's claim goes stale: markLost lengthens its window (review round 48).
        const held = lost.timedOut ? { busy: false, stopped: true, until: lostRunEndsAt(lost) } : { busy, until: lostRunEndsAt(lost) };
        try {
          sessionStorage.setItem(fromPitchHeldKey(pitchId), JSON.stringify(held));
        } catch {
          /* the hold still stands on this screen */
        }
        return setFromPitch({ pitchId, run: { state: "held", ...held } });
      }
      if (!res.ok) {
        const said = typeof d?.error === "string" && d.error.trim() ? d.error.trim() : "Couldn't rebuild this pitch into a practice.";
        return setFromPitch({ pitchId, run: { state: "refused", message: said } });
      }
      const sc = d?.scenario ?? null;
      setScenario(sc);
      if (sc) {
        if (sc.persona) setPersona(sc.persona);
        // Never over what the rep has typed into the situation box.
        const situation = sc.situation;
        if (situation) setCustom((c) => (c.trim() ? c : situation));
      }
      const f = d?.focus?.trim().slice(0, 600);
      if (f) {
        setPracticeFocus((prev) => prev ?? f);
        scenarioAttemptedRef.current = f; // the pitch already IS the scenario — don't let the focus effect regenerate
      }
    } finally {
      setScenarioLoading(false);
    }
  }, []);

  useEffect(() => {
    try {
      const pid = new URLSearchParams(window.location.search).get("pitchId")?.trim();
      if (!pid) return;
      // Don't clobber a recovered in-progress practice; an explicit pitch launch otherwise starts a fresh replay.
      if (sessionStorage.getItem(STORAGE_KEY)) return;
      // A rebuild held by an earlier load of this page is still inside its window: say so and ask for nothing.
      const kept = JSON.parse(sessionStorage.getItem(fromPitchHeldKey(pid)) ?? "null") as { busy?: unknown; until?: unknown; stopped?: unknown } | null;
      if (kept && typeof kept.until === "number" && Date.now() < kept.until) {
        setFromPitch({ pitchId: pid, run: { state: "held", busy: kept.busy === true, until: kept.until, stopped: kept.stopped === true } });
        return;
      }
      sessionStorage.removeItem(fromPitchHeldKey(pid));
      void loadFromPitch(pid);
    } catch {
      /* ignore — the pitch seed is optional; a plain roleplay still works */
    }
  }, [loadFromPitch]);

  // A held rebuild is freed, and said once, when its window has passed.
  const fromPitchUntil = fromPitch?.run?.state === "held" ? fromPitch.run.until : null;
  const fromPitchId = fromPitch?.pitchId ?? null;
  useEffect(() => {
    if (fromPitchUntil === null || !fromPitchId) return;
    const t = setTimeout(() => {
      try {
        sessionStorage.removeItem(fromPitchHeldKey(fromPitchId));
      } catch {
        /* nothing kept */
      }
      setFromPitch({ pitchId: fromPitchId, run: { state: "freed" } });
    }, Math.max(0, fromPitchUntil - Date.now()) + 250);
    return () => clearTimeout(t);
  }, [fromPitchUntil, fromPitchId]);

  useEffect(() => {
    try {
      // A deal, assigned or test practice is not kept for recovery: brought back without its link it would resume as a
      // plain practice, saving the deal's words as a skill and losing the assignment (review 2026-12-20).
      if (dealRun || assignment || testRun) {
        sessionStorage.removeItem(STORAGE_KEY);
        return;
      }
      if (phase === "chat" && messages.length > 0) {
        sessionStorage.setItem(
          STORAGE_KEY,
          JSON.stringify({ context, persona, voice: prospectVoice ?? undefined, custom, focus: practiceFocus ?? undefined, difficulty, messages })
        );
      } else if (phase === "chat") {
        // messages.length === 0 while in chat = a failed FIRST turn just rolled the optimistic rep
        // line back to empty. Without clearing, the earlier setItem's orphaned lone rep message
        // survives in sessionStorage, and the recovery effect resurrects it on reload — the rep then
        // sends again and ships TWO rep turns in a row to the prospect. Clear the orphan here. (Not
        // touched during the "setup" phase, so the mount-time recovery read is unaffected.)
        sessionStorage.removeItem(STORAGE_KEY);
      }
    } catch {
      /* ignore */
    }
  }, [phase, messages, context, persona, prospectVoice, custom, practiceFocus, difficulty, dealRun, assignment, testRun]);

  const start = () => {
    try {
      sessionStorage.removeItem(STORAGE_KEY);
    } catch {
      /* ignore */
    }
    setMessages([]);
    setReview(null);
    setScorecard(null);
    setError(null);
    setInput("");
    // A fresh practice has no review in doubt (cross-exam round 35, D6).
    setReviewMaybeAt(null);
    setPhase("chat");
  };

  const post = async (phaseArg: "turn" | "review", msgs: Msg[]) => {
    const res = await sendJson("/api/coach/sales-session/roleplay", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        phase: phaseArg,
        context,
        persona,
        customPrompt: custom.trim() || undefined,
        focus: practiceFocus ?? undefined,
        difficulty,
        assignmentId: assignment?.id,
        ...(testRun ? { testRun: true, scenarioId: testRun.id } : {}),
        ...(dealRun ? { dealRun: true } : {}),
        messages: msgs,
      }),
    });
    if (!res.ok) {
      if (res.unknown) throw new Error(phaseArg === "review" ? (assignment ? ASSIGNED_REVIEW_NO_ANSWER : REVIEW_NO_ANSWER) : "Couldn't reach the coach");
      const said = (res.j as { error?: unknown }).error;
      throw new Error(typeof said === "string" && said.trim() ? said : "Couldn't reach the coach");
    }
    return res.j;
  };

  const send = async (spoken?: string) => {
    const text = (spoken ?? input).trim();
    if (!text || sending) return;
    const next: Msg[] = [...messages, { role: "rep", text }];
    setMessages(next);
    setInput("");
    setSending(true);
    setError(null);
    try {
      const { reply, seal } = await post("turn", next);
      // A 200 whose body was cut off reads as {}: never an empty prospect turn (cross-exam round 33, D1).
      if (typeof reply !== "string" || !reply.trim()) throw new Error("The coach's reply was cut off. Send your line again.");
      // An assigned practice's reply comes sealed; the seal goes back with it at the review.
      setMessages((m) => [...m, { role: "prospect", text: reply as string, ...(typeof seal === "string" ? { seal } : {}) }]);
      if (voiceOn) void speak(reply as string);
    } catch (e) {
      setError(errorText(e));
      // Roll back the optimistic rep turn — a failed send must not strand an
      // unanswered message in the thread (which would also push two rep turns
      // in a row to the prospect on the next attempt). Restore the text to the
      // input so retry is one tap, clean. (L2 error-path robustness.)
      setMessages((m) => m.slice(0, -1));
      setInput(text);
    } finally {
      setSending(false);
    }
  };

  // The rep's spoken line, heard and sent as their turn.
  const hear = async (audio: Blob) => {
    setHearing(true);
    setVoiceNote(null);
    try {
      const res = await fetch("/api/coach/sales-session/roleplay/voice/listen", { method: "POST", headers: { "Content-Type": audio.type || "audio/webm" }, body: audio });
      if (!res.ok) return void (await voiceFailed(res));
      const { text } = (await res.json()) as { text: string };
      await send(text);
    } catch {
      setVoiceNote("Couldn't hear that. Try again, or type your line.");
    } finally {
      setHearing(false);
    }
  };
  const ptt = usePushToTalk((a) => void hear(a));

  const endReview = async () => {
    if (reviewing || reviewingRef.current) return;
    reviewingRef.current = true;
    const lines = messages.length;
    setReviewing(true);
    setError(null);
    try {
      const { review: rev, scorecard: sc, attempt: at } = await post("review", messages);
      // A cut-off answer left the review undefined, the page blank and the practice's saved copy deleted (cross-exam
      // round 33, D1). The copy is dropped only once a whole review is here.
      const whole = rev as Partial<Review> | undefined;
      if (!whole || typeof whole !== "object" || typeof whole.summary !== "string") throw new Error(assignment ? ASSIGNED_REVIEW_NO_ANSWER : REVIEW_NO_ANSWER);
      setReview(rev as Review);
      setReviewMaybeAt(null);
      setScorecard((sc as Scorecard | undefined) ?? null);
      setAttempt((at as { passed: boolean | null; passScore: number | null } | undefined) ?? null);
      setPhase("review");
      // Roleplay is done — drop the in-progress recovery copy.
      try {
        sessionStorage.removeItem(STORAGE_KEY);
      } catch {
        /* ignore */
      }
    } catch (e) {
      const said = errorText(e);
      if (said === REVIEW_NO_ANSWER || said === ASSIGNED_REVIEW_NO_ANSWER) setReviewMaybeAt(lines);
      setError(said);
    } finally {
      reviewingRef.current = false;
      setReviewing(false);
    }
  };

  const canReview = messages.filter((m) => m.role === "rep").length >= 1;

  return (
    <>
      <TopBar title={ROLEPLAY_PRACTICE_LABEL} subtitle="Simulated pitches" />
      <div className="flex-1 min-h-0 flex flex-col bg-base">
        {/* ── Setup ───────────────────────────────────────────────── */}
        {phase === "setup" && (
          <div className="flex-1 overflow-y-auto px-4 md:px-8 py-6 max-w-2xl mx-auto w-full space-y-4">
            {/* Cross-exam round 59: an AI-written scenario (for a focus or from a pitch) is saved nowhere before the practice
                starts, so a reload pays for another; marked while its card shows it. A manager's or a deal's is read back. */}
            <UnsavedResult shown={!!practiceFocus && !!scenario && !assignment && !dealRun && !testRun} />
            {fromPitch?.run?.state === "held" && (
              <p role="status" className="text-xs text-amber-700 dark:text-amber-300">
                {heldRunLine({ busy: fromPitch.run.busy, stopped: fromPitch.run.stopped, endsAt: fromPitch.run.until }, FROM_PITCH_WHAT, "it is not asked for again")} A general practice works now.
              </p>
            )}
            {(fromPitch?.run?.state === "freed" || fromPitch?.run?.state === "refused") && (
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <p role="alert" className="text-amber-700 dark:text-amber-300">
                  {fromPitch.run.state === "freed" ? freedRunLine(FROM_PITCH_WHAT) : fromPitch.run.message}
                </p>
                {fromPitch.run.state === "freed" && <button
                  type="button"
                  disabled={scenarioLoading}
                  onClick={() => void loadFromPitch(fromPitch.pitchId)}
                  className="rounded-lg border border-default px-2 py-1 text-primary hover:bg-surface-raised disabled:opacity-50"
                >
                  Rebuild it from the pitch
                </button>}
              </div>
            )}
            {practiceFocus && (
              <DeckCard className="p-4 flex items-start gap-3 border-ember-400/40 bg-ember-400/[0.06]">
                <div className="w-10 h-10 rounded-xl border border-ember-400/40 bg-surface flex items-center justify-center shrink-0">
                  <GraduationCap className="w-5 h-5 text-brand" strokeWidth={1.5} aria-hidden />
                </div>
                <div>
                  <p className="text-[10px] uppercase tracking-wide text-muted">You&apos;re practicing</p>
                  <p className="text-sm text-primary font-medium leading-snug mt-0.5">{practiceFocus}</p>
                  <p className="text-[11px] text-muted mt-1">
                    The prospect will create moments that test this — you&apos;ll get a score on how well you applied it.
                  </p>
                </div>
              </DeckCard>
            )}

            {/* AI-written scenario for this focus (founder 2026-08-27) — a concrete, realistic situation that will test
                the skill. Regenerate for a different one. Falls back silently to the plain focus seed if generation fails. */}
            {practiceFocus && (scenarioLoading || scenario || scenarioRun.held(`scenario:${practiceFocus}`) || scenarioRun.freed === `scenario:${practiceFocus}`) && (
              <DeckCard className="p-4">
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <p className="text-[10px] uppercase tracking-wide text-muted">Your scenario</p>
                  {!assignment && !dealRun && !testRun && <button
                    type="button"
                    onClick={() => void loadScenario(practiceFocus)}
                    disabled={scenarioLoading || scenarioRun.held(`scenario:${practiceFocus}`)}
                    className="inline-flex items-center gap-1 text-[10px] font-semibold text-brand/80 hover:text-brand disabled:opacity-40"
                    title="Write a different scenario"
                  >
                    <RotateCcw className="w-3 h-3" aria-hidden />
                    New scenario
                  </button>}
                </div>
                {scenarioRun.holds[`scenario:${practiceFocus}`] && !scenarioLoading && (
                  <p role="status" className="text-xs text-amber-700 dark:text-amber-300 mb-1.5">
                    {heldRunLine(scenarioRun.holds[`scenario:${practiceFocus}`]!, SCENARIO_WHAT, "asking for a new one stays off")} You can practice with the skill as it is meanwhile.
                  </p>
                )}
                {scenarioRun.freed === `scenario:${practiceFocus}` && !scenarioRun.held(`scenario:${practiceFocus}`) && !scenarioLoading && (
                  <p role="alert" className="text-xs text-amber-700 dark:text-amber-300 mb-1.5">{freedRunLine(SCENARIO_WHAT)}</p>
                )}
                {scenarioLoading && !scenario ? (
                  <p className="text-xs text-muted flex items-center gap-2">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden />
                    Writing a scenario for you…
                  </p>
                ) : scenario ? (
                  <>
                    {scenario.title && <p className="text-sm text-primary font-semibold">{scenario.title}</p>}
                    {scenario.persona && <p className="text-xs text-brand mt-0.5">{scenario.persona}</p>}
                    {scenario.situation && (
                      <p className="text-xs text-secondary leading-relaxed mt-1.5">{scenario.situation}</p>
                    )}
                  </>
                ) : null}
              </DeckCard>
            )}

            {dealRun && (
              <DeckCard className="p-4">
                <p className="text-[10px] uppercase tracking-wide text-muted">Practice for your next call — not recorded</p>
                <p className="text-sm text-primary font-semibold">{dealRun.title}</p>
                <p className="text-xs text-secondary mt-0.5">
                  Built from the deal: its stage, the people on it by role{dealRun.hasBrief ? ", and its brief's risks and next steps" : ""}. The deal&apos;s and its contacts&apos; names, and contact details, are replaced. The conversation isn&apos;t saved; your score goes into your practice history as &ldquo;Practice for a deal&apos;s next call&rdquo;.
                </p>
                {/* C-ENAB-21: rehearse with everyone on the call or one of them, by role and title (built on the server). */}
                {dealRun.personas.length > 1 && (
                  <label className="mt-2 block text-xs text-secondary">
                    Rehearse with
                    <select
                      value={dealRun.pick}
                      disabled={phase !== "setup"}
                      onChange={(e) => {
                        const i = Number(e.target.value);
                        const p = dealRun.personas[i];
                        if (!p) return;
                        setDealRun({ ...dealRun, pick: i });
                        setPersona(p.persona);
                        setScenario((sc) => (sc ? { ...sc, persona: p.persona } : sc));
                      }}
                      className="ml-2 rounded-lg border border-default bg-surface px-2 py-1 text-xs text-primary disabled:opacity-60"
                    >
                      {dealRun.personas.map((p, i) => (
                        <option key={i} value={i}>
                          {p.label}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </DeckCard>
            )}

            {testRun && (
              <DeckCard className="p-4">
                <p className="text-[10px] uppercase tracking-wide text-muted">Test run — not recorded</p>
                <p className="text-sm text-primary font-semibold">{testRun.title}</p>
                <p className="text-xs text-secondary mt-0.5">
                  Try the scenario the way a rep will see it, before you assign it. Nothing is saved or counted
                  {testRun.passScore !== null ? `; its pass mark is ${testRun.passScore}/100` : ""}.
                </p>
              </DeckCard>
            )}

            {/* Assigned practice lives in Remote Sales → Training (founder 2026-11-22: separate modules). */}
            {assignment && (
              <DeckCard className="p-4">
                <p className="text-[10px] uppercase tracking-wide text-muted">Assigned practice</p>
                <p className="text-sm text-primary font-semibold">{assignment.title}</p>
                <p className="text-xs text-secondary mt-0.5">
                  Your attempt is scored on the skill below and shared with the manager who assigned it
                  {assignment.passScore !== null ? ` — pass mark ${assignment.passScore}/100` : ""}.
                </p>
                {/* A practice step in a course returns to the course (2026-11-26, 0357): the next step is there. */}
                <Link href="/dashboard/remote-sales/training" className="mt-1 inline-block text-xs font-semibold text-brand hover:underline">
                  Back to Training
                </Link>
              </DeckCard>
            )}

            <DeckCard className="p-4 flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl border border-ember-400/40 bg-surface flex items-center justify-center shrink-0">
                <Target className="w-5 h-5 text-brand" strokeWidth={1.5} aria-hidden />
              </div>
              <p className="text-xs text-secondary leading-relaxed">
                Practice a pitch against an AI prospect — pick who you&apos;re
                selling to, run the conversation, then get a quick review. It&apos;s
                practice, so nothing here counts against your real sessions.
              </p>
            </DeckCard>

            <LearningHint
              as="block"
              category="Sales Coach · Roleplay"
              title="Channel"
              whatItIs="Whether you're practicing an in-person doorstep conversation or a remote video call."
              why="The two are pitched differently — the prospect reacts to doorstep timing in person, and to pacing and framing on video. Practice the one you're about to do for real."
              how="Pick the channel, then choose who you're up against."
              principle="Practice the channel you're actually in."
            >
              <div>
                <SectionLabel icon={Target}>Channel</SectionLabel>
                <div className="grid grid-cols-3 gap-2 mt-2">
                  <DeckGhostButton
                    active={context === "in_person"}
                    disabled={!!assignment}
                    onClick={() => setContext("in_person")}
                  >
                    <DoorOpen className="w-3.5 h-3.5" aria-hidden />
                    In-person
                  </DeckGhostButton>
                  <DeckGhostButton
                    active={context === "video"}
                    disabled={!!assignment}
                    onClick={() => setContext("video")}
                  >
                    <Video className="w-3.5 h-3.5" aria-hidden />
                    Video
                  </DeckGhostButton>
                  <DeckGhostButton
                    active={context === "phone"}
                    disabled={!!assignment}
                    onClick={() => setContext("phone")}
                  >
                    <Phone className="w-3.5 h-3.5" aria-hidden />
                    Phone
                  </DeckGhostButton>
                </div>
              </div>
            </LearningHint>

            <LearningHint
              as="block"
              category="Sales Coach · Roleplay"
              title="Who you're pitching"
              whatItIs="The prospect persona the AI will play — each reacts and objects differently."
              why="Reps get comfortable pitching the easy prospect and freeze on the hard one. Choosing the persona lets you drill the exact kind of buyer you struggle with, safely, before it's a real door."
              how="Pick a persona, or add your own description below for a specific situation."
              principle="Rehearse the hard room, not the easy one."
            >
              <div>
                <SectionLabel icon={Target}>Who you&apos;re pitching</SectionLabel>
                {/* A persona set by a deal, an assignment or a test run is the one practiced (and graded): the generic
                    cards would silently replace it (2026-12-20, seen in the dry-run capture), so they're not offered. */}
                {(dealRun || assignment || testRun) ? (
                  <p className="mt-2 text-xs text-secondary">Set by {dealRun ? "the deal, above" : "the scenario, above"}.</p>
                ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mt-2">
                  {PERSONAS.map((p) => (
                    <button
                      key={p.label}
                      type="button"
                      onClick={() => setPersona(p.label)}
                      className={`text-left rounded-xl border px-3 py-2.5 transition-colors ${
                        persona === p.label
                          ? "border-ember-400/60 bg-ember-400/10"
                          : "border-default bg-surface hover:border-strong"
                      }`}
                    >
                      <span className="block text-sm text-primary font-medium">
                        {p.label}
                      </span>
                      <span className="block text-[11px] text-muted mt-0.5">
                        {p.hint}
                      </span>
                    </button>
                  ))}
                </div>
                )}
                <input
                  type="text"
                  value={custom}
                  onChange={(e) => setCustom(e.target.value)}
                  readOnly={!!assignment}
                  aria-label="Describe the situation (optional)"
                  placeholder="Optional: describe the situation (e.g. 'renewing homeowner, burned by last vendor')"
                  className="w-full text-xs bg-surface border border-default rounded-xl px-3 py-2.5 text-primary placeholder:text-muted focus:outline-none focus:border-ember-400/50 mt-2.5"
                />
              </div>
            </LearningHint>

            <div>
              <SectionLabel icon={Target}>How hard</SectionLabel>
              <div role="radiogroup" aria-label="How hard" className="mt-2 grid grid-cols-3 gap-2">
                {DIFFICULTY_LEVELS.map((d) => (
                  <button
                    key={d.value}
                    type="button"
                    role="radio"
                    aria-checked={difficulty === d.value}
                    disabled={!!assignment || !!testRun}
                    onClick={() => setDifficulty(d.value)}
                    className={`rounded-xl border px-3 py-2 text-left transition-colors disabled:opacity-60 ${difficulty === d.value ? "border-ember-400/60 bg-ember-400/10" : "border-default bg-surface hover:border-strong"}`}
                  >
                    <span className="block text-sm font-medium text-primary">{d.label}</span>
                    <span className="mt-0.5 block text-[11px] text-muted">{d.hint}</span>
                  </button>
                ))}
              </div>
              {(assignment || testRun) && <p className="mt-1 text-[11px] text-muted">Set by the scenario.</p>}
            </div>

            {/* C-ENAB-15/21: offered only when voice practice is on for the company (the same verdict as the Voice button). */}
            {voiceAllowed && (
              <div>
                <SectionLabel icon={Volume2}>Prospect&apos;s voice</SectionLabel>
                <select
                  value={prospectVoice ?? ""}
                  onChange={(e) => setProspectVoice(isCuratedVoiceId(e.target.value) ? e.target.value : null)}
                  aria-label="Prospect's voice"
                  className="mt-2 w-full text-sm bg-surface border border-default rounded-xl px-3 py-2.5 text-primary focus:outline-none focus:border-ember-400/50"
                >
                  <option value="">Company voice</option>
                  {CURATED_VOICES.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name}: {v.description.split(" · ")[0]}
                    </option>
                  ))}
                </select>
                <p className="mt-1 text-[11px] text-muted">Heard when you turn Voice on during the practice.</p>
              </div>
            )}

            <DeckButton
              onClick={start}
              icon={<ArrowRight className="w-4 h-4" aria-hidden />}
              className="w-full"
            >
              Start roleplay
            </DeckButton>
          </div>
        )}

        {/* ── Chat ────────────────────────────────────────────────── */}
        {phase === "chat" && (
          <>
            <div
              ref={scrollRef}
              className="flex-1 min-h-0 overflow-y-auto px-4 md:px-8 py-4 max-w-2xl mx-auto w-full space-y-3"
            >
              <p className="text-[11px] text-muted text-center">
                Playing: <span className="text-brand">{persona}</span> ·{" "}
                {context === "in_person" ? "In-person" : context === "phone" ? "Phone" : "Video"} · {DIFFICULTY_LEVELS.find((d) => d.value === difficulty)?.label}
                {voiceAllowed && prospectVoice && <> · Voice: {CURATED_VOICES.find((v) => v.id === prospectVoice)?.name}</>}
              </p>
              {messages.length === 0 && (
                <p className="text-xs text-muted text-center py-8 leading-relaxed">
                  Open your pitch — type your first line the way you&apos;d say
                  it at the door.
                </p>
              )}
              {messages.map((m, i) => (
                <div
                  key={i}
                  className={`flex ${m.role === "rep" ? "justify-end" : "justify-start"}`}
                >
                  <div
                    className={`max-w-[80%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed ${
                      m.role === "rep"
                        ? "bg-ember-400 text-[#09090B] rounded-br-sm"
                        : "bg-surface-raised text-primary rounded-bl-sm"
                    }`}
                  >
                    {m.text}
                  </div>
                </div>
              ))}
              {sending && (
                <div className="flex justify-start">
                  <div className="bg-surface-raised text-muted rounded-2xl rounded-bl-sm px-3.5 py-2.5 text-sm">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden />
                  </div>
                </div>
              )}
              {error && (
                <p role="alert" className="text-[11px] text-amber-600 dark:text-amber-300 text-center">{error}</p>
              )}
              {(voiceNote || ptt.micError) && (
                <p role="status" className="text-[11px] text-amber-600 dark:text-amber-300 text-center">{ptt.micError ?? voiceNote}</p>
              )}
            </div>

            <div className="flex-shrink-0 border-t border-white/[0.08] bg-brand-shell px-3 md:px-8 py-2.5 pb-[max(0.6rem,env(safe-area-inset-bottom))]">
              <div className="max-w-2xl mx-auto w-full flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void endReview()}
                  disabled={!canReview || reviewing || sending}
                  className="text-[11px] text-muted hover:text-ember-400 disabled:opacity-40 shrink-0 whitespace-nowrap px-1"
                  title="End the roleplay and get a review"
                >
                  {/* An assigned practice is scored once (the route refuses a second): its line says to check Training,
                      so the button keeps its name rather than offering to review again (supervisor round 36). */}
                  {reviewing ? "Reviewing…" : reviewMaybeAt === messages.length && !assignment ? "Review again anyway" : "End & review"}
                </button>
                {voiceAllowed && (
                  <button
                    type="button"
                    aria-pressed={voiceOn}
                    onClick={() => {
                      setVoiceOn((v) => !v);
                      setVoiceNote(null);
                      if (voiceOn) playing.current?.pause();
                    }}
                    title={voiceOn ? "Voice on: speak your lines, hear the prospect" : "Practice out loud"}
                    className={`shrink-0 inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-[11px] ${voiceOn ? "bg-ember-400/20 text-ember-400" : "text-muted hover:text-ember-400"}`}
                  >
                    <Volume2 className="w-3.5 h-3.5" aria-hidden /> Voice
                  </button>
                )}
                {voiceAllowed && voiceOn && (
                  <button
                    type="button"
                    onClick={() => (ptt.recording ? ptt.stop() : void ptt.start())}
                    disabled={sending || reviewing || hearing}
                    aria-label={ptt.recording ? "Stop and send your line" : "Speak your line"}
                    className={`shrink-0 w-10 h-10 rounded-xl flex items-center justify-center transition-colors disabled:opacity-40 ${ptt.recording ? "bg-red-500 text-white animate-pulse" : "bg-black/30 border border-white/10 text-white hover:border-ember-400/50"}`}
                  >
                    {hearing ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : <Mic className="w-4 h-4" aria-hidden />}
                  </button>
                )}
                <input
                  type="text"
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      void send();
                    }
                  }}
                  aria-label="Your line to the prospect"
                  placeholder="Your line…"
                  disabled={sending || reviewing}
                  className="flex-1 min-w-0 text-sm bg-black/30 border border-white/10 rounded-xl px-3 py-2.5 text-white placeholder:text-ink-400 focus:outline-none focus:border-ember-400/50"
                />
                <button
                  type="button"
                  onClick={() => void send()}
                  disabled={!input.trim() || sending || reviewing}
                  aria-label="Send"
                  className="shrink-0 w-10 h-10 rounded-xl bg-ember-400 hover:bg-ember-500 disabled:opacity-40 text-[#09090B] flex items-center justify-center transition-colors"
                >
                  <Send className="w-4 h-4" aria-hidden />
                </button>
              </div>
            </div>
          </>
        )}

        {/* ── Review ──────────────────────────────────────────────── */}
        {phase === "review" && review && (
          <div className="flex-1 overflow-y-auto px-4 md:px-8 py-6 max-w-2xl mx-auto w-full space-y-4">
            <SectionLabel icon={Sparkles}>Practice review</SectionLabel>
            {/* F4 (A21): honestly mark this as the lighter practice review —
                a roleplay has no diarized/timed call, so it can't produce the
                real After Pitch timeline + scores. */}
            <p className="text-[11px] text-muted -mt-1.5">
              A quick practice read. Your real calls get the full timeline and
              score in the After Pitch Summary.
            </p>

            {/* C-ENAB-17: interaction stats, counted from this practice's own messages. */}
            <InteractionStatsCard messages={messages} />

            {/* Focus scorecard — only when this was a focus-seeded practice (?focus=). Scores how well the rep applied
                the ONE skill they were drilling. applied:false is an honest outcome, shown plainly (no fake score). */}
            {scorecard && (
              <DeckCard className="p-4 border-ember-400/40 bg-ember-400/[0.05]">
                <div className="flex items-start gap-3">
                  <div className="w-11 h-11 rounded-xl border border-ember-400/40 bg-surface flex items-center justify-center shrink-0">
                    <Award className="w-5 h-5 text-brand" strokeWidth={1.5} aria-hidden />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-[10px] uppercase tracking-wide text-muted">Skill practiced</p>
                    <p className="text-sm text-primary font-medium leading-snug mt-0.5">{scorecard.focus}</p>
                    {scorecard.applied ? (
                      <div className="flex items-baseline gap-1.5 mt-2">
                        <span className="text-2xl font-bold text-brand tabular-nums">{scorecard.score}</span>
                        <span className="text-[11px] text-muted">/ 100 on this skill</span>
                      </div>
                    ) : (
                      <p className="text-xs text-amber-600 dark:text-amber-300 mt-2 leading-relaxed">
                        You didn&apos;t get to this skill this time — run it again and look for the moment to use it.
                      </p>
                    )}
                    {attempt && attempt.passed !== null && (
                      <p className="text-xs mt-2 font-semibold text-primary">
                        {attempt.passed
                          ? `Passed (mark ${attempt.passScore}/100).`
                          : attempt.passScore === null
                            ? "This practice didn't reach the skill yet, so it isn't counted as done. Try again."
                            : `Not passed yet — the mark is ${attempt.passScore}/100. Try again.`}
                      </p>
                    )}
                    {scorecard.nextRep && (
                      <p className="text-xs text-secondary leading-relaxed mt-2">
                        <span className="text-muted">Next attempt: </span>
                        {scorecard.nextRep}
                      </p>
                    )}
                  </div>
                </div>
              </DeckCard>
            )}
            {scorecard?.criteria && <PracticeCriteriaCard criteria={scorecard.criteria} />}

            {review.summary ? (
              <DeckCard className="p-4">
                <p className="text-sm text-primary leading-relaxed">
                  {review.summary}
                </p>
              </DeckCard>
            ) : (
              <DeckCard className="p-4">
                <p className="text-xs text-muted leading-relaxed">
                  That was a short one — run a longer roleplay to get a fuller
                  read.
                </p>
              </DeckCard>
            )}

            {review.whatWorked.length > 0 && (
              <div className="space-y-2">
                <SectionLabel icon={CheckCircle2}>What worked</SectionLabel>
                <DeckCard className="divide-y divide-default overflow-hidden">
                  {review.whatWorked.map((w, i) => (
                    <div key={i} className="flex items-start gap-2.5 px-4 py-3">
                      <CheckCircle2
                        className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5"
                        aria-hidden
                      />
                      <p className="text-xs text-secondary leading-relaxed">{w}</p>
                    </div>
                  ))}
                </DeckCard>
              </div>
            )}

            {review.toImprove.length > 0 && (
              <div className="space-y-2">
                <SectionLabel icon={Target}>To work on</SectionLabel>
                <DeckCard className="divide-y divide-default overflow-hidden">
                  {review.toImprove.map((t, i) => (
                    <div key={i} className="flex items-start gap-2.5 px-4 py-3">
                      <Target
                        className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5"
                        aria-hidden
                      />
                      <p className="text-xs text-secondary leading-relaxed">{t}</p>
                    </div>
                  ))}
                </DeckCard>
              </div>
            )}

            {review.correctLine && (
              <div className="space-y-2">
                <SectionLabel icon={Quote}>A stronger line</SectionLabel>
                <DeckCard className="p-4">
                  <p className="text-sm text-primary leading-relaxed font-medium">
                    &ldquo;{review.correctLine.line}&rdquo;
                  </p>
                  <p className="text-xs text-secondary leading-relaxed mt-1.5">
                    {review.correctLine.why}
                  </p>
                </DeckCard>
              </div>
            )}

            <PracticeFollowUp messages={messages} focus={practiceFocus} reviewSummary={review.summary} />

            <div className="flex gap-2 pt-1">
              <DeckButton
                onClick={() => setPhase("setup")}
                icon={<RotateCcw className="w-4 h-4" aria-hidden />}
                className="flex-1"
              >
                Practice again
              </DeckButton>
              {/* C-ENAB-19: step up — the same practice, one level harder, straight into the conversation. */}
              {!assignment && !testRun && difficulty !== "advanced" && (
                <DeckButton
                  onClick={() => { setDifficulty(difficulty === "easy" ? "intermediate" : "advanced"); start(); }}
                  icon={<ArrowRight className="w-4 h-4" aria-hidden />}
                  className="flex-1"
                >
                  Try it harder
                </DeckButton>
              )}
            </div>
          </div>
        )}
      </div>
    </>
  );
}
