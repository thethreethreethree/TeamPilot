"use client";

import { useRouter } from "next/navigation";
import TopBar from "@/components/layout/TopBar";
import { LearningHint } from "@/components/learning/LearningHint";
import { useCompanyName } from "@/lib/hooks/useCompany";
import { fetchSignals, type SignalsMode } from "@/lib/data/signals";
import { supabaseEnabled } from "@/lib/supabase/client";
import { loadRun, saveRun, clearRun } from "@/lib/diagnosis/persistence";
import { closeLoopRequests } from "@/lib/diagnosis/closeLoopRequests";
import {
  DIAGNOSIS_STEPS,
  canAdvance,
  deriveRetrospectivePatterns,
  describeGapToGate,
  evaluateUnderstandingGate,
  summarizeEvidence,
  type CandidateResolution,
  type DiagnosisRun,
  type DiagnosisStep,
  type GateEvaluation,
  type OutsideViewReading,
  type RetrospectivePattern,
  type RippleEffect,
  type SignalRef,
} from "@/lib/diagnosis";
import {
  Activity,
  ChevronRight,
  CircleHelp,
  Eye,
  GitMerge,
  Layers,
  Lightbulb,
  Lock,
  RefreshCw,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { formatInTimeZone } from "@/lib/datetime/format";
import { errorText } from "@/lib/http/errorText";
import { freedRunLine, heldRunLine, usePaidRunHold } from "@/lib/http/usePaidRunHold";
import { UnsavedResult } from "@/components/system/UnsavedResult";
import { OUTSIDE_VIEW_MAX_S, RIPPLE_TRACE_MAX_S } from "@/lib/http/webRunWindows";
import { inputRunKey } from "@/lib/http/inputRunKey";

const STEP_META: Record<
  DiagnosisStep,
  { label: string; icon: React.ComponentType<{ className?: string }>; section: string }
> = {
  data: { label: "Data-as-Asset", icon: Layers, section: "§1.1" },
  retrospective: { label: "Retrospective", icon: Activity, section: "§1.2" },
  outsideView: { label: "Outside View", icon: Eye, section: "§1.3" },
  gate: { label: "Understanding Gate", icon: ShieldCheck, section: "§3.2" },
  rippleTrace: { label: "Ripple Trace", icon: GitMerge, section: "§1.5" },
  decide: { label: "Decide", icon: Lightbulb, section: "§3.3" },
  close: { label: "Close the Loop", icon: Sparkles, section: "§1.6" },
};

const emptyRun: DiagnosisRun = {
  id: "run-local",
  startedAt: new Date(0).toISOString(),
  situation: "",
  retrospective: [],
  outsideViews: [],
  problemHypothesis: null,
  gate: null,
  candidates: [],
};

export default function DiagnosePage() {
  const companyName = useCompanyName();
  const [run, setRun] = useState<DiagnosisRun>({
    ...emptyRun,
    startedAt: "demo-start",
  });
  const [step, setStep] = useState<DiagnosisStep>("data");
  const [restoredFrom, setRestoredFrom] = useState<string | null>(null);

  // Step 1 — Data (real signals from DB; demo fixtures only when Supabase off)
  const [signals, setSignals] = useState<SignalRef[]>([]);
  const [signalsMode, setSignalsMode] = useState<SignalsMode>("live-empty");
  const [loadingSignals, setLoadingSignals] = useState(false);

  const loadSignals = async () => {
    setLoadingSignals(true);
    const res = await fetchSignals({ sinceDays: 30 });
    setSignals(res.signals);
    setSignalsMode(res.mode);
    setLoadingSignals(false);
  };

  // Restore from localStorage on mount.
  useEffect(() => {
    const persisted = loadRun();
    if (persisted) {
      setRun(persisted.run);
      setRestoredFrom(persisted.savedAt);
    }
    loadSignals();
  }, []);

  // Auto-save on any change to the run. The run itself carries only the paid outside views and the chosen candidate
  // (with its ripples): the hypothesis and the candidate list live in liveRun, so they never made a fresh run count as
  // started, and a fresh session saved nothing at all (cross-exam round 60). A run counts once it holds any of them, and
  // a closed one is not written back after clearRun().
  useEffect(() => {
    const empty =
      run.startedAt === "demo-start" &&
      run.candidates.length === 0 &&
      !run.problemHypothesis &&
      run.outsideViews.length === 0 &&
      !run.chosen;
    if (empty || run.resolutionId) return;
    saveRun(run);
  }, [run]);

  const resetRun = () => {
    setRun({ ...emptyRun, startedAt: "demo-start" });
    setStep("data");
    setRestoredFrom(null);
    clearRun();
    draftProblemRef.current = null;
  };

  // Step 3 — Outside view input
  const [currentRead, setCurrentRead] = useState("");
  const [loadingOutside, setLoadingOutside] = useState(false);
  const [outsideError, setOutsideError] = useState("");

  // Step 4 — Hypothesis + gate
  const [hypothesisTitle, setHypothesisTitle] = useState("");
  const [hypothesisKind, setHypothesisKind] = useState("operational_bottleneck");
  const [hypothesisDiagnosis, setHypothesisDiagnosis] = useState("");

  // Step 5 — Candidate action + ripple trace
  const [candidateAction, setCandidateAction] = useState("");
  const [candidateExpected, setCandidateExpected] = useState("");
  const [loadingRipples, setLoadingRipples] = useState(false);
  const [ripples, setRipples] = useState<RippleEffect[] | null>(null);
  const [rippleError, setRippleError] = useState("");
  // Neither run is saved by the server, so a lost answer holds its button until that run has had time to finish, and the
  // route's busy answer does the same (sweep 2026-12-26): a second press paid for a second run.
  const outsideRun = usePaidRunHold(OUTSIDE_VIEW_MAX_S, "diagnose-outside-view");
  const rippleRun = usePaidRunHold(RIPPLE_TRACE_MAX_S, "diagnose-ripple-trace");

  // Step 6 — Decide
  const [chosenNote, setChosenNote] = useState("");

  // Step 7 — Close the loop (§1.6). Persists the problem +
  // resolution atomically via the close-loop API. Previously the
  // close step was visual-only (showed the chosen candidate as
  // JSON, said "in live mode this calls close_problem()" — but
  // had no button to actually call it). Audit finding flagged
  // this as Critical: the §1.6 close-the-loop pathway was
  // structurally incomplete.
  const [closingLoop, setClosingLoop] = useState(false);
  // Synchronous re-entrancy latch: `closingLoop` is React state, so a double-click fires both onClick
  // handlers before the button re-renders to disabled — both read closingLoop===false and proceed, writing
  // TWO problems + TWO resolutions + TWO problem.resolved events onto the append-only event chain for one
  // logical diagnosis (close_problem doesn't dedupe). A ref flips synchronously, so the 2nd call bails.
  const closingLoopRef = useRef(false);
  // The draft problem this hypothesis already made, so a retry after a held gate or a failed close reuses it instead
  // of adding another draft each time (problems are append-only and cannot be removed). Keyed to the hypothesis:
  // an edited one is a new problem.
  const draftProblemRef = useRef<{ key: string; id: string } | null>(null);
  const [closeError, setCloseError] = useState("");
  const [closedResolutionId, setClosedResolutionId] = useState<string | null>(
    null
  );
  const router = useRouter();

  const stepIndex = DIAGNOSIS_STEPS.indexOf(step);
  const advance = canAdvance(run, step);

  // Derived values (recomputed live as the run state updates)
  const patterns = useMemo<RetrospectivePattern[]>(
    () => (signals.length > 0 ? deriveRetrospectivePatterns({ signals, events: [] }) : []),
    [signals]
  );
  // Held per the inputs sent, as the server's claims are (review round 51): a stopped run on one read or action no
  // longer holds the button for different words the server would take.
  const evidenceSummary = useMemo(() => summarizeEvidence(patterns), [patterns]);
  const outsideKey = inputRunKey("outside", [currentRead, evidenceSummary, 3]);
  const outsideHold = outsideRun.holds[outsideKey];
  const rippleKey = inputRunKey("ripples", [hypothesisTitle, hypothesisDiagnosis, candidateAction, evidenceSummary]);
  const rippleHold = rippleRun.holds[rippleKey];

  const liveRun: DiagnosisRun = useMemo(
    () => ({
      ...run,
      retrospective: patterns,
      problemHypothesis: hypothesisTitle.trim()
        ? {
            kind: hypothesisKind,
            title: hypothesisTitle,
            diagnosis: hypothesisDiagnosis,
          }
        : null,
      gate: hypothesisTitle.trim()
        ? evaluateUnderstandingGate({
            signalCount: patterns.reduce((sum, p) => sum + p.occurrences, 0),
            distinctSources: patterns.flatMap((p) => p.distinctSources),
            diagnosis: hypothesisDiagnosis,
          })
        : null,
      candidates:
        ripples && candidateAction.trim()
          ? [
              {
                action: candidateAction,
                reasoning: hypothesisDiagnosis,
                expectedOutcome: candidateExpected,
                predictedRipples: ripples,
              },
            ]
          : [],
    }),
    [
      run,
      patterns,
      hypothesisTitle,
      hypothesisKind,
      hypothesisDiagnosis,
      candidateAction,
      candidateExpected,
      ripples,
    ]
  );


  const requestOutsideView = async () => {
    setLoadingOutside(true);
    setOutsideError("");
    try {
      const out = await outsideRun.send<{ readings?: OutsideViewReading[]; error?: string }>(outsideKey, () =>
        fetch("/api/diagnosis/outside-view", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            currentRead,
            evidenceSummary,
            count: 3,
          }),
        }),
      );
      // Lost or already being written: the held line says so. A refusal says the route's own sentence.
      if (out.kind === "skipped" || out.kind === "held") return;
      if (out.kind === "refused") throw new Error(out.body?.error ?? "Couldn't generate outside views. Try again.");
      const readings = out.body.readings ?? [];
      setRun((r) => ({ ...r, outsideViews: readings }));
    } catch (err) {
      setOutsideError(errorText(err));
    } finally {
      setLoadingOutside(false);
    }
  };

  const requestRipples = async () => {
    setLoadingRipples(true);
    setRippleError("");
    try {
      const out = await rippleRun.send<{ ripples?: RippleEffect[]; error?: string }>(rippleKey, () =>
        fetch("/api/diagnosis/ripple-trace", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            problemTitle: hypothesisTitle,
            diagnosis: hypothesisDiagnosis,
            candidateAction,
            contextSummary: evidenceSummary,
          }),
        }),
      );
      if (out.kind === "skipped" || out.kind === "held") return;
      if (out.kind === "refused") throw new Error(out.body?.error ?? "Couldn't trace the ripples. Try again.");
      setRipples(out.body.ripples ?? []);
    } catch (err) {
      setRippleError(errorText(err));
    } finally {
      setLoadingRipples(false);
    }
  };

  const commitChoice = (candidate: CandidateResolution) => {
    setRun((r) => ({ ...r, chosen: candidate }));
  };

  /**
   * §1.6 Close the Loop — persists the problem + resolution
   * atomically. Two-step because the diagnose flow produces a
   * problem hypothesis (text) rather than a problem row reference,
   * and close_problem() requires a problem_id:
   *
   *   1. POST /api/problems to create the problem row using the
   *      hypothesis fields. The Understanding Gate (§3.2) is
   *      enforced server-side; if signals are below threshold,
   *      this step returns gateHold and we surface the message.
   *   2. POST /api/diagnosis/close with the returned problem.id
   *      + the chosen candidate's fields + reasoning (the
   *      hypothesisDiagnosis joined with chosenNote, ensuring
   *      ≥40 chars per the API's Rule-2 enforcement).
   *
   * On success: capture the resolutionId, surface a success state,
   * and offer navigation to /dashboard/resolutions where the new
   * row is now visible.
   */
  const closeTheLoop = async () => {
    if (!liveRun.chosen || !supabaseEnabled) return;
    if (closingLoopRef.current) return; // a double-click's 2nd call bails here (before React re-renders)
    closingLoopRef.current = true;
    setClosingLoop(true);
    setCloseError("");
    try {
      // Compose the reasoning. The API requires ≥40 chars; pad
      // the operator's chosenNote with the structural diagnosis
      // so the reasoning carries both the WHY (hypothesis) and
      // the perspective (operator's note).
      const reasoning = [hypothesisDiagnosis.trim(), chosenNote.trim()]
        .filter(Boolean)
        .join("\n\n— Why this is the right call:\n");
      if (reasoning.length < 40) {
        setCloseError(
          `Reasoning is too short — flesh out the hypothesis or add a note explaining why this is the right call. Needs ≥40 chars total (currently ${reasoning.length}).`
        );
        setClosingLoop(false);
        return;
      }

      // Save as a draft, surface it (the Understanding Gate), then close it: see closeLoopRequests for why in that order.
      const result = await closeLoopRequests(
        (url, init) => fetch(url, init),
        { title: hypothesisTitle.trim(), kind: hypothesisKind, diagnosis: hypothesisDiagnosis.trim(), signalIds: signals.map((s) => s.id) },
        { action: liveRun.chosen.action, reasoning, expectedOutcome: liveRun.chosen.expectedOutcome },
        draftProblemRef.current,
      );
      if (!result.ok) {
        draftProblemRef.current = result.draft;
        setCloseError(result.error);
        setClosingLoop(false);
        return;
      }
      const closeData = { resolutionId: result.resolutionId };
      draftProblemRef.current = null;
      setClosedResolutionId(closeData.resolutionId ?? null);
      setRun((r) => ({
        ...r,
        // The run is closed: the auto-save does not write it back after clearRun() below (cross-exam round 60).
        resolutionId: closeData.resolutionId ?? "closed",
        chosen: r.chosen
          ? { ...r.chosen, resolutionId: closeData.resolutionId }
          : r.chosen,
      }));
      // Persistence: clear the local run so the next diagnose
      // session starts fresh. The resolution + problem are now
      // canonical in the DB.
      clearRun();
    } catch (err) {
      setCloseError(
        errorText(err, "Network error closing the loop.")
      );
    } finally {
      setClosingLoop(false);
      closingLoopRef.current = false;
    }
  };

  return (
    <div className="min-h-screen bg-base">
      {/* Cross-exam round 60: the outside views and the chosen candidate (with its ripples) are saved with the run in this
          browser by the auto-save above, but a ripple trace is not until its candidate is chosen; marked while it is the
          only copy. */}
      <UnsavedResult shown={!!ripples && ripples.length > 0 && run.chosen?.predictedRipples !== ripples} />
      <TopBar
        title="Living Diagnosis"
        subtitle={`${companyName} · The constitution as runtime`}
      />

      <div className="p-4 md:p-6 max-w-7xl mx-auto space-y-6">
        <div className="flex items-start gap-3 p-3 rounded-xl bg-ember-400/5 border border-ember-400/20">
          <Activity className="w-4 h-4 text-brand mt-0.5 flex-shrink-0" />
          <p className="text-xs text-secondary leading-relaxed">
            This is the diagnostic discipline operating on your data. The engine refuses to
            advance steps until the constitution&apos;s gates pass — when a step is held,
            it tells you exactly what&apos;s missing. The System guides; you decide.
          </p>
        </div>

        {restoredFrom && (
          <div className="flex items-center justify-between gap-3 p-3 rounded-xl bg-emerald-500/5 border border-emerald-500/20">
            <p className="text-xs text-primary">
              Restored from local save ({formatInTimeZone(restoredFrom)}).
              Continue or reset to start fresh.
            </p>
            <button
              onClick={resetRun}
              className="text-xs text-primary hover:text-primary border border-emerald-500/30 hover:border-emerald-500/60 px-3 py-1 rounded-lg"
            >
              Reset run
            </button>
          </div>
        )}

        {/* Step stepper */}
        <LearningHint
          as="block"
          category="Diagnose · §1.1"
          title="The 7-step Living Diagnosis loop"
          whatItIs="The §1.1 method made walkable: Data-as-Asset (events) → Retrospective Identification (look at the record) → Outside-View Identification (counter tunnel vision) → Understanding Gate (≥3 signals, diagnosis ≥80 chars) → Ripple Trace (what else does this affect) → Decision (the move + the WHY) → Close the Loop (capture as resolution). Each step has its own card; the stepper lets you jump between them after they've cleared their prerequisites."
          why="Most teams skip steps 1–4 and start at 6. That's how you get fast-but-wrong decisions. The stepper exists to make the discipline VISIBLE — when you're tempted to skip the Outside View, the step glows at you. Every step the team takes leaves an immutable chain event so the next audit can see whether the discipline held."
          how="Walk top to bottom on the first run. The stepper indicates which steps have cleared (filled circle) vs pending (outline circle). Click a cleared step to revisit; the System lets you jump forward only when the gate would pass."
          principle="The order isn't arbitrary; it's the structural prevention of misdiagnosis. The stepper is the discipline made navigable."
        >
          <StepStepper current={step} liveRun={liveRun} onJump={setStep} />
        </LearningHint>

        {/* Step canvas */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 space-y-6">
            {step === "data" && (
              <StepCard step="data">
                <p className="text-sm text-secondary mb-4">
                  Assemble the record. Signals are immutable observations derived from events
                  — the entry point of the loop (§1.1).
                </p>
                <div className="flex items-center gap-3 mb-4">
                  <button
                    onClick={loadSignals}
                    disabled={loadingSignals}
                    className="text-xs text-brand hover:text-primary border border-ember-400/30 hover:border-ember-400/60 px-3 py-1.5 rounded-lg transition-all disabled:opacity-50 flex items-center gap-1.5"
                  >
                    <RefreshCw className={`w-3 h-3 ${loadingSignals ? "animate-spin" : ""}`} />
                    Refresh signals
                  </button>
                  <span className="text-xs text-muted">
                    {signals.length} signal{signals.length === 1 ? "" : "s"} ·{" "}
                    {signalsMode === "demo-fixtures"
                      ? "demo fixtures"
                      : signalsMode === "live-empty"
                      ? "live (none yet)"
                      : signalsMode === "live-error"
                      ? "load failed"
                      : "live data"}
                  </span>
                </div>
                {signals.length > 0 ? (
                  <ul className="space-y-1 max-h-60 overflow-y-auto pr-2">
                    {signals.map((s) => (
                      <li
                        key={s.id}
                        className="text-xs text-secondary font-mono p-2 rounded bg-surface border border-default"
                      >
                        <span className="text-brand">{s.kind}</span>{" "}
                        <span className="text-muted">@ {s.source}</span>{" "}
                        <span className="text-muted">· {s.observed_at}</span>
                      </li>
                    ))}
                  </ul>
                ) : signalsMode === "live-error" ? (
                  <EmptyHint alert text="Couldn't load signals — a temporary error, not an empty stream. Press Refresh signals to try again." />
                ) : signalsMode === "live-empty" ? (
                  <EmptyHint
                    text={
                      supabaseEnabled
                        ? "No signals yet. Signals are produced by the events chain — create tasks (which emit events) and the DB derive_signals_for_event() function will populate this stream."
                        : "Demo mode — configure Supabase keys in .env.local to use real signals."
                    }
                  />
                ) : (
                  <EmptyHint text="No demo signals available." />
                )}
              </StepCard>
            )}

            {step === "retrospective" && (
              <StepCard step="retrospective">
                <p className="text-sm text-secondary mb-4">
                  Look backward (§1.2). Patterns require ≥3 occurrences across ≥2 distinct
                  sources — single observations stay as anecdotes.
                </p>
                {patterns.length === 0 ? (
                  <EmptyHint text="No patterns in the loaded record yet. This is correct — anecdote-level evidence should not become a pattern." />
                ) : (
                  <ul className="space-y-3">
                    {patterns.map((p, i) => (
                      <li
                        key={i}
                        className="p-3 rounded-xl bg-surface border border-default"
                      >
                        <p className="text-sm text-primary">{p.description}</p>
                        <p className="text-[10px] text-muted mt-2 font-mono">
                          {p.distinctSources.join(" · ")}
                        </p>
                        <p className="text-[10px] text-muted mt-1">
                          {p.earliestObserved} → {p.latestObserved}
                        </p>
                      </li>
                    ))}
                  </ul>
                )}
              </StepCard>
            )}

            {step === "outsideView" && (
              <StepCard step="outsideView">
                <p className="text-sm text-secondary mb-4">
                  Counter tunnel vision (§1.3). State YOUR current read; the System
                  generates alternative framings from a stance with no investment in it.
                </p>
                <textarea aria-label="What do you currently think is going on?"
                  value={currentRead}
                  onChange={(e) => setCurrentRead(e.target.value)}
                  placeholder="What do you currently think is going on?"
                  rows={4}
                  className="w-full bg-surface border border-default rounded-xl px-4 py-3 text-sm text-primary placeholder:text-muted focus:outline-none focus:border-ember-400/50 focus:ring-1 focus:ring-ember-400/30 transition-colors resize-none leading-relaxed mb-3"
                />
                <button
                  onClick={() => void requestOutsideView()}
                  disabled={loadingOutside || Boolean(outsideHold) || !currentRead.trim()}
                  className="flex items-center gap-2 bg-ember-400 hover:bg-ember-500 disabled:opacity-40 text-[#09090B] font-semibold px-4 py-2 rounded-lg transition-all text-xs"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loadingOutside ? "animate-spin" : ""}`} />
                  {loadingOutside ? "Generating alternatives…" : "Generate outside views"}
                </button>
                {outsideError && (
                  <p role="alert" className="text-xs text-red-400 mt-2">{outsideError}</p>
                )}
                {outsideHold && !loadingOutside && (
                  <p role="status" className="text-xs text-amber-700 dark:text-amber-300 mt-2">{heldRunLine(outsideHold, "The outside views")}</p>
                )}
                {outsideRun.freed === outsideKey && !outsideHold && !loadingOutside && (
                  <p role="alert" className="text-xs text-amber-700 dark:text-amber-300 mt-2">
                    {freedRunLine("The outside views")} Press Generate outside views to ask again.
                  </p>
                )}
                {run.outsideViews.length > 0 && (
                  <div className="space-y-3 mt-5">
                    {run.outsideViews.map((v: OutsideViewReading, i) => (
                      <div
                        key={i}
                        className="p-3 rounded-xl bg-violet-500/5 border border-violet-500/20"
                      >
                        <p className="text-sm text-primary mb-2">{v.framing}</p>
                        <p className="text-[10px] text-violet-300 uppercase tracking-widest">
                          challenges
                        </p>
                        <p className="text-xs text-secondary mb-2">{v.whatItChallenges}</p>
                        <p className="text-[10px] text-violet-300 uppercase tracking-widest">
                          if true then
                        </p>
                        <p className="text-xs text-secondary">{v.ifTrueThen}</p>
                      </div>
                    ))}
                  </div>
                )}
              </StepCard>
            )}

            {step === "gate" && (
              <StepCard step="gate">
                <p className="text-sm text-secondary mb-4">
                  State your problem hypothesis. The gate (§3.2) refuses to surface a
                  problem unless evidence + WHY are sufficient.
                </p>
                <div className="space-y-3">
                  <input aria-label="Problem title — one line"
                    value={hypothesisTitle}
                    onChange={(e) => setHypothesisTitle(e.target.value)}
                    placeholder="Problem title — one line"
                    className="w-full bg-surface border border-default rounded-xl px-4 py-2.5 text-sm text-primary placeholder:text-muted focus:outline-none focus:border-ember-400/50"
                  />
                  <input aria-label="Kind"
                    value={hypothesisKind}
                    onChange={(e) => setHypothesisKind(e.target.value)}
                    placeholder="Kind — e.g. operational_bottleneck, financial_risk"
                    className="w-full bg-surface border border-default rounded-xl px-4 py-2.5 text-sm text-secondary placeholder:text-muted focus:outline-none focus:border-ember-400/50 font-mono"
                  />
                  <textarea aria-label="Diagnosis — state the WHY. Required to be ≥80 characters."
                    value={hypothesisDiagnosis}
                    onChange={(e) => setHypothesisDiagnosis(e.target.value)}
                    placeholder="Diagnosis — state the WHY. Required to be ≥80 characters."
                    rows={5}
                    className="w-full bg-surface border border-default rounded-xl px-4 py-3 text-sm text-primary placeholder:text-muted focus:outline-none focus:border-ember-400/50 resize-none"
                  />
                  <div className="flex items-center justify-end">
                    <p
                      className={`text-[10px] tabular-nums ${
                        hypothesisDiagnosis.trim().length < 80
                          ? "text-muted"
                          : "text-emerald-400"
                      }`}
                    >
                      {hypothesisDiagnosis.trim().length} / 80+ chars
                    </p>
                  </div>
                </div>
                {liveRun.gate && <GateBadge gate={liveRun.gate} />}
              </StepCard>
            )}

            {step === "rippleTrace" && (
              <StepCard step="rippleTrace">
                <p className="text-sm text-secondary mb-4">
                  Propose an action. The System traces what else it affects, with WHY
                  for each ripple (§1.5, §2).
                </p>
                <input aria-label="Candidate action — what would you do?"
                  value={candidateAction}
                  onChange={(e) => setCandidateAction(e.target.value)}
                  placeholder="Candidate action — what would you do?"
                  className="w-full bg-surface border border-default rounded-xl px-4 py-2.5 text-sm text-primary placeholder:text-muted focus:outline-none focus:border-ember-400/50 mb-3"
                />
                <input aria-label="Expected outcome (your prediction — recorded for measurement)"
                  value={candidateExpected}
                  onChange={(e) => setCandidateExpected(e.target.value)}
                  placeholder="Expected outcome (your prediction — recorded for measurement)"
                  className="w-full bg-surface border border-default rounded-xl px-4 py-2.5 text-sm text-secondary placeholder:text-muted focus:outline-none focus:border-ember-400/50 mb-3"
                />
                <button
                  onClick={() => void requestRipples()}
                  disabled={loadingRipples || Boolean(rippleHold) || !candidateAction.trim()}
                  className="flex items-center gap-2 bg-ember-400 hover:bg-ember-500 disabled:opacity-40 text-[#09090B] font-semibold px-4 py-2 rounded-lg transition-all text-xs"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loadingRipples ? "animate-spin" : ""}`} />
                  {loadingRipples ? "Tracing ripples…" : "Trace ripples"}
                </button>
                {rippleError && <p role="alert" className="text-xs text-red-400 mt-2">{rippleError}</p>}
                {rippleHold && !loadingRipples && (
                  <p role="status" className="text-xs text-amber-700 dark:text-amber-300 mt-2">{heldRunLine(rippleHold, "The ripple trace")}</p>
                )}
                {rippleRun.freed === rippleKey && !rippleHold && !loadingRipples && (
                  <p role="alert" className="text-xs text-amber-700 dark:text-amber-300 mt-2">
                    {freedRunLine("The ripple trace")} Press Trace ripples to ask again.
                  </p>
                )}
                {ripples && (
                  <div className="space-y-3 mt-5">
                    {ripples.length === 0 ? (
                      <EmptyHint text="No meaningful ripples surfaced. Either the action is genuinely contained, or the context wasn't rich enough to predict ripples." />
                    ) : (
                      ripples.map((r, i) => (
                        <div
                          key={i}
                          className="p-3 rounded-xl bg-surface border border-default"
                        >
                          <p className="text-sm text-primary mb-1">
                            <span className="font-mono text-xs text-brand">
                              {r.affectedSubject}
                            </span>{" "}
                            — {r.effect}
                          </p>
                          <p className="text-[10px] text-muted mt-2 uppercase tracking-widest">
                            confidence: {r.confidence}
                          </p>
                          <p className="text-xs text-secondary mt-1 italic">why: {r.reasoning}</p>
                        </div>
                      ))
                    )}
                  </div>
                )}
              </StepCard>
            )}

            {step === "decide" && (
              <StepCard step="decide">
                <p className="text-sm text-secondary mb-4">
                  The decision is yours (§3.3). The engine has surfaced the candidate and
                  its ripples; you commit, hybrid, or defer.
                </p>
                {liveRun.candidates.length === 0 ? (
                  <EmptyHint text="No ripple-traced candidate yet. Go back to step 5 and propose an action." />
                ) : (
                  liveRun.candidates.map((c, i) => (
                    <div
                      key={i}
                      className="p-4 rounded-xl bg-ember-400/5 border border-ember-400/20 mb-4"
                    >
                      <p className="text-sm font-medium text-primary">{c.action}</p>
                      <p className="text-[10px] text-muted mt-2 uppercase tracking-widest">why</p>
                      <p className="text-xs text-secondary">{c.reasoning}</p>
                      <p className="text-[10px] text-muted mt-2 uppercase tracking-widest">
                        expected outcome
                      </p>
                      <p className="text-xs text-secondary">{c.expectedOutcome}</p>
                      <p className="text-[10px] text-muted mt-2 uppercase tracking-widest">
                        ripples ({c.predictedRipples.length})
                      </p>
                      <p className="text-xs text-secondary">
                        {c.predictedRipples.map((r) => r.affectedSubject).join(", ") || "none"}
                      </p>
                      <button
                        onClick={() => commitChoice(c)}
                        className="mt-3 flex items-center gap-2 bg-emerald-500/20 hover:bg-emerald-500/30 text-primary font-semibold px-4 py-2 rounded-lg transition-all text-xs"
                      >
                        Commit to this
                      </button>
                    </div>
                  ))
                )}
                <textarea aria-label="Optional note — what made this the right call from your perspective?"
                  value={chosenNote}
                  onChange={(e) => setChosenNote(e.target.value)}
                  placeholder="Optional note — what made this the right call from your perspective?"
                  rows={3}
                  className="w-full bg-surface border border-default rounded-xl px-4 py-3 text-sm text-primary placeholder:text-muted focus:outline-none focus:border-ember-400/50 resize-none"
                />
              </StepCard>
            )}

            {step === "close" && (
              <StepCard step="close">
                <p className="text-sm text-secondary mb-4">
                  Close the loop (§1.6). The resolution is recorded; a problem.resolved
                  event is emitted; the loop feeds back into the chain.
                </p>
                {!liveRun.chosen ? (
                  <EmptyHint text="No commitment yet. Return to Decide and commit to a candidate." />
                ) : closedResolutionId ? (
                  // Success state — the loop is closed; the problem
                  // was surfaced and the resolution recorded. Offer
                  // navigation to the resolutions page where the new
                  // row is now visible.
                  <div className="p-5 rounded-xl bg-emerald-500/10 border border-emerald-500/40">
                    <p className="text-sm font-semibold text-emerald-300 mb-2">
                      ✓ Loop closed. Resolution recorded.
                    </p>
                    <p className="text-xs text-secondary mb-4 leading-relaxed">
                      The problem was surfaced through the Understanding
                      Gate and the resolution is saved to the record (§3.1).
                      A durability review is scheduled for 7 days from now,
                      to check whether the fix held.
                    </p>
                    <button
                      type="button"
                      onClick={() =>
                        router.push("/dashboard/resolutions")
                      }
                      className="bg-ember-400 hover:bg-ember-500 text-[#09090B] text-sm font-semibold px-4 py-2 rounded-lg transition-colors"
                    >
                      View the resolution →
                    </button>
                  </div>
                ) : (
                  <div className="p-4 rounded-xl bg-emerald-500/5 border border-emerald-500/20">
                    <p className="text-sm font-medium text-primary mb-2">
                      Ready to persist.
                    </p>
                    <p className="text-xs text-secondary mb-3">
                      Closing the loop does three things in one step: surfaces
                      the problem through the Understanding Gate, saves the
                      resolution, and records that the problem was resolved.
                    </p>
                    <pre className="text-[10px] text-muted bg-surface p-3 rounded-lg overflow-x-auto mb-3">
{JSON.stringify(liveRun.chosen, null, 2)}
                    </pre>
                    {closeError && (
                      <p role="alert" className="text-xs text-red-400 bg-red-500/10 border border-red-500/30 rounded-lg p-3 mb-3 leading-relaxed">
                        {closeError}
                      </p>
                    )}
                    {!supabaseEnabled ? (
                      <p className="text-[11px] text-muted italic">
                        Demo mode — close-the-loop requires a live Supabase
                        project (it writes to problems + resolutions +
                        events).
                      </p>
                    ) : (
                      <LearningHint
                        category="Diagnose · §1.6"
                        title="Close the loop"
                        whatItIs="The final step of the §1.1 Living Diagnosis loop — atomically writes BOTH the problem row (with diagnosis + supporting signals) AND the resolution row (with chosen action + reasoning ≥40 chars). The problem lands in 'resolved' state; the resolution lands in 'pending review' state with the 7-day durability clock already running."
                        why="§1.6 (close the loop) is what makes the entire diagnostic discipline pay off. The team did the hard work in steps 1–6; closing the loop is how that work gets compounded into the team's playbook. Skipping it means the team did the diagnosis but never recorded the outcome — the next time the same shape returns, the team has to re-derive."
                        how="Click once you've actually picked an action AND can articulate the WHY in ≥40 chars. The System refuses shorter reasoning — that's the structural defense against close-without-thinking. After close, you land on /dashboard/resolutions where the new row shows the durability clock counting down."
                        principle="The loop closes the team's reasoning into reusable form. Skipping the close is how reasoning evaporates."
                      >
                        <button
                          type="button"
                          onClick={closeTheLoop}
                          disabled={closingLoop}
                          className="bg-ember-400 hover:bg-ember-500 disabled:opacity-50 disabled:cursor-not-allowed text-[#09090B] text-sm font-semibold px-4 py-2 rounded-lg transition-colors"
                        >
                          {closingLoop
                            ? "Closing the loop…"
                            : "Close the loop"}
                        </button>
                      </LearningHint>
                    )}
                  </div>
                )}
              </StepCard>
            )}
          </div>

          {/* Right column — engine state / advance gate */}
          <div className="space-y-6">
            <div className="glass-card p-5 border-ember-400/20">
              <p className="text-[10px] text-brand uppercase tracking-widest mb-2">
                Engine state
              </p>
              <p className="text-sm text-primary mb-1">
                Step {stepIndex + 1} of {DIAGNOSIS_STEPS.length}: {STEP_META[step].label}
              </p>
              <p className="text-xs text-muted">{STEP_META[step].section}</p>
              <div
                className={`mt-4 p-3 rounded-xl border ${
                  advance.ok
                    ? "bg-emerald-500/5 border-emerald-500/20"
                    : "bg-yellow-500/5 border-yellow-500/20"
                }`}
              >
                <p
                  className={`text-[10px] uppercase tracking-widest mb-1 ${
                    advance.ok ? "text-emerald-300" : "text-yellow-300"
                  }`}
                >
                  {advance.ok ? "advance allowed" : "engine holds"}
                </p>
                <p className="text-xs text-primary leading-relaxed">{advance.reason}</p>
              </div>
              <div className="mt-4 flex items-center justify-between">
                <button
                  onClick={() => {
                    const target = DIAGNOSIS_STEPS[Math.max(0, stepIndex - 1)];
                    if (target) setStep(target);
                  }}
                  disabled={stepIndex === 0}
                  className="text-xs text-muted hover:text-secondary disabled:opacity-30"
                >
                  ← back
                </button>
                <button
                  onClick={() => {
                    const target = DIAGNOSIS_STEPS[Math.min(DIAGNOSIS_STEPS.length - 1, stepIndex + 1)];
                    if (target) setStep(target);
                  }}
                  disabled={
                    !advance.ok || stepIndex === DIAGNOSIS_STEPS.length - 1
                  }
                  className="flex items-center gap-1 text-xs text-brand hover:text-primary disabled:opacity-30"
                >
                  next <ChevronRight className="w-3 h-3" />
                </button>
              </div>
            </div>

            <div className="glass-card p-5">
              <p className="text-[10px] text-muted uppercase tracking-widest mb-2">
                Loop chain
              </p>
              <ul className="space-y-2 text-xs">
                <ChainRow label="events" value={"— (foundation)"} muted />
                <ChainRow
                  label="signals"
                  value={`${signals.length} loaded`}
                  muted={signals.length === 0}
                />
                <ChainRow
                  label="patterns"
                  value={`${patterns.length} surfaced`}
                  muted={patterns.length === 0}
                />
                <ChainRow
                  label="problem"
                  value={hypothesisTitle ? "stated" : "—"}
                  muted={!hypothesisTitle}
                />
                <ChainRow
                  label="gate"
                  value={
                    liveRun.gate
                      ? liveRun.gate.passes
                        ? "passes"
                        : "holds"
                      : "—"
                  }
                  muted={!liveRun.gate}
                />
                <ChainRow
                  label="ripples"
                  value={ripples ? `${ripples.length} traced` : "—"}
                  muted={!ripples}
                />
                <ChainRow
                  label="resolution"
                  value={liveRun.chosen ? "committed" : "—"}
                  muted={!liveRun.chosen}
                />
              </ul>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────
// Subcomponents
// ─────────────────────────────────────────────────────────────

function StepStepper({
  current,
  liveRun,
  onJump,
}: {
  current: DiagnosisStep;
  liveRun: DiagnosisRun;
  onJump: (s: DiagnosisStep) => void;
}) {
  const currentIndex = DIAGNOSIS_STEPS.indexOf(current);
  return (
    <div className="overflow-x-auto -mx-4 md:mx-0 px-4 md:px-0">
    <div className="grid grid-cols-7 gap-2 min-w-[600px]">
      {DIAGNOSIS_STEPS.map((s, i) => {
        const meta = STEP_META[s];
        const Icon = meta.icon;
        const active = s === current;
        const reached = i <= currentIndex;
        const advance = canAdvance(liveRun, s);
        return (
          <button
            key={s}
            onClick={() => onJump(s)}
            className={`flex flex-col items-center gap-1 p-3 rounded-xl border transition-colors text-left ${
              active
                ? "bg-ember-400/15 border-ember-400/50"
                : reached
                ? "border-default hover:border-strong"
                : "border-default opacity-50"
            }`}
            title={advance.reason}
          >
            <div className="flex items-center gap-1.5" aria-hidden="true">
              <Icon
                className={`w-3.5 h-3.5 ${
                  active ? "text-brand" : "text-muted"
                }`}
              />
              {!advance.ok && <Lock className="w-2.5 h-2.5 text-yellow-400" />}
            </div>
            <span
              className={`text-[10px] font-medium ${
                active ? "text-brand" : "text-secondary"
              }`}
            >
              {meta.label}
            </span>
            <span aria-hidden="true" className="text-[9px] text-muted font-mono">{meta.section}</span>
          </button>
        );
      })}
    </div>
    </div>
  );
}

function StepCard({
  step,
  children,
}: {
  step: DiagnosisStep;
  children: React.ReactNode;
}) {
  const meta = STEP_META[step];
  const Icon = meta.icon;
  return (
    <div className="glass-card p-5">
      <div className="flex items-center gap-2 mb-1">
        <Icon className="w-4 h-4 text-brand" />
        <h2 className="text-sm font-semibold text-primary">{meta.label}</h2>
        <span className="text-[10px] text-muted font-mono">{meta.section}</span>
      </div>
      <div className="mt-3">{children}</div>
    </div>
  );
}

// A failure said here is announced (sweep 2026-12-26); an empty stream is not.
function EmptyHint({ text, alert = false }: { text: string; alert?: boolean }) {
  return (
    <div className="flex items-start gap-3 p-3 rounded-xl bg-surface border border-default">
      <CircleHelp className="w-4 h-4 text-muted flex-shrink-0 mt-0.5" />
      <p role={alert ? "alert" : undefined} className="text-xs text-muted leading-relaxed">{text}</p>
    </div>
  );
}

function GateBadge({ gate }: { gate: GateEvaluation }) {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-atomic="true"
      className={`mt-4 p-3 rounded-xl border ${
        gate.passes
          ? "bg-emerald-500/5 border-emerald-500/20"
          : "bg-yellow-500/5 border-yellow-500/20"
      }`}
    >
      <div className="flex items-center gap-2 mb-2">
        <ShieldCheck
          aria-hidden="true"
          className={`w-4 h-4 ${gate.passes ? "text-emerald-400" : "text-yellow-400"}`}
        />
        <p
          className={`text-[10px] uppercase tracking-widest ${
            gate.passes ? "text-emerald-300" : "text-yellow-300"
          }`}
        >
          {gate.passes ? "gate passes" : "gate holds"}
        </p>
      </div>
      {/* gate.reason is the natural-language explanation; it's the primary
          content the live region announces. */}
      <p className="text-xs text-primary mb-2">{gate.reason}</p>
      {!gate.passes && (
        <p className="text-[10px] text-primary">{describeGapToGate(gate)}</p>
      )}
      <div className="grid grid-cols-3 gap-2 mt-3 text-[10px] text-muted">
        <div>
          signals: <span className="text-secondary font-mono">{gate.signalCount}</span> /{" "}
          <span className="font-mono">{gate.threshold.minSignals}</span>
        </div>
        <div>
          sources:{" "}
          <span className="text-secondary font-mono">{gate.distinctSourceCount}</span> /{" "}
          <span className="font-mono">{gate.threshold.minDistinctSources}</span>
        </div>
        <div>
          chars:{" "}
          <span className="text-secondary font-mono">{gate.diagnosisCharCount}</span> /{" "}
          <span className="font-mono">{gate.threshold.minDiagnosisChars}</span>
        </div>
      </div>
    </div>
  );
}

function ChainRow({
  label,
  value,
  muted,
}: {
  label: string;
  value: string;
  muted: boolean;
}) {
  return (
    <li className="flex items-center justify-between">
      <span className={`font-mono ${muted ? "text-muted" : "text-secondary"}`}>
        {label}
      </span>
      <span className={`text-xs ${muted ? "text-muted" : "text-primary"}`}>
        {value}
      </span>
    </li>
  );
}
