"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import LoadFailedLine from "@/components/ui/LoadFailedLine";
import {
  Stethoscope,
  Loader2,
  Save,
  X,
  Send,
  Sparkles,
  Quote,
  Eye,
  Lightbulb,
  MessageCircleQuestion,
  Check,
  History,
} from "lucide-react";
import { LearningHint } from "@/components/learning/LearningHint";
import { MAX_SOURCE_CHARS } from "@/lib/dissect/constants";
// Data-contract types from the shared, framework-agnostic module so the client and
// the server engine can't drift (§A13/§A14).
import type { ConversationDissect, CoachTurn } from "@/lib/dissect/types";
import { sendJson, MAY_HAVE_GONE_THROUGH } from "@/lib/http/fetchJson";
import { freedRunLine, heldRunLine, usePaidRunHold } from "@/lib/http/usePaidRunHold";
import { DISSECT_ANALYZE_MAX_S } from "@/lib/http/webRunWindows";
import { inputRunKey } from "@/lib/http/inputRunKey";
import { UnsavedResult } from "@/components/system/UnsavedResult";

/**
 * Dissect a Conversation (founder 2026-07-07).
 *
 * Paste any conversation → summarize → dissect the PROBLEM (Living Diagnosis
 * applied to a pasted conversation) → Ask Coach (§3.3 guide-don't-overtake).
 * Per-chat / ephemeral: nothing persists unless the user hits Save the topic.
 * Close discards an unsaved thread (never a DB delete — §3.1) and returns a
 * clean slate. A saved topic persists in the Saved list.
 */

type SavedItem = { id: string; title: string; createdAt: string };

export default function DissectPage() {
  const [sourceText, setSourceText] = useState("");
  const [dissect, setDissect] = useState<ConversationDissect | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [analyzeErr, setAnalyzeErr] = useState<string | null>(null);
  // A dissect is not saved until Save the topic, so a lost answer holds Dissect until that run has had time to finish,
  // and the route's busy answer does the same (sweep 2026-12-26): a second press paid for a second dissect. The hold
  // outlives Close the topic, because the run it waits on goes on either way.
  const analyzeRun = usePaidRunHold(DISSECT_ANALYZE_MAX_S, "dissect-analyze");
  // Held per the pasted text, as the server's claim is (review round 51): a stopped dissect of one conversation no longer
  // holds the button for a different one the server would take.
  const analyzeKey = inputRunKey("dissect", [sourceText]);
  const analyzeHold = analyzeRun.holds[analyzeKey];

  // Ask Coach thread (ephemeral).
  const [hypothesis, setHypothesis] = useState("");
  const [sharedHypothesis, setSharedHypothesis] = useState(false);
  const [question, setQuestion] = useState("");
  const [askError, setAskError] = useState<string | null>(null);
  const [thread, setThread] = useState<CoachTurn[]>([]);
  const [asking, setAsking] = useState(false);

  // Save / list.
  const [title, setTitle] = useState("");
  const [saving, setSaving] = useState(false);
  const [savedId, setSavedId] = useState<string | null>(null);
  const [saveErr, setSaveErr] = useState<string | null>(null);
  const [saved, setSaved] = useState<SavedItem[]>([]);
  // The saved list couldn't be read — said, never "Nothing saved yet" over saved work.
  const [savedFailed, setSavedFailed] = useState(false);
  const [readonly, setReadonly] = useState(false); // viewing a loaded saved topic

  const threadEndRef = useRef<HTMLDivElement | null>(null);
  // Staleness guard: Close / a new dissect / loading a saved topic bump this, so an
  // in-flight async response that lands AFTER the user moved on is dropped instead
  // of repopulating a reset/closed workspace (a real concurrency bug).
  const requestSeq = useRef(0);
  // Focus target for Close: the Close button unmounts when the workspace clears, so
  // focus would fall to <body> and a keyboard user would lose their place (WCAG 2.4.3).
  const sourceRef = useRef<HTMLTextAreaElement | null>(null);

  const loadSavedList = useCallback(async () => {
    try {
      const res = await fetch("/api/dissect/topics");
      if (!res.ok) {
        setSavedFailed(true);
        return;
      }
      const d = await res.json();
      setSaved((d.topics ?? []) as SavedItem[]);
      setSavedFailed(false);
    } catch {
      setSavedFailed(true);
    }
  }, []);

  useEffect(() => {
    void loadSavedList();
  }, [loadSavedList]);

  useEffect(() => {
    threadEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [thread]);

  async function runDissect() {
    const content = sourceText.trim();
    if (content.length < 40) {
      setAnalyzeErr(
        "Paste a bit more of the conversation — there isn't enough here to diagnose honestly."
      );
      return;
    }
    const seq = ++requestSeq.current; // this dissect supersedes any prior in-flight
    setAnalyzing(true);
    setAnalyzeErr(null);
    setDissect(null);
    setThread([]); setAskError(null);
    setSavedId(null);
    try {
      const out = await analyzeRun.send<{ dissect?: ConversationDissect; error?: string }>(inputRunKey("dissect", [content]), () =>
        fetch("/api/dissect/analyze", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ content }),
        }),
      );
      if (seq !== requestSeq.current) return; // superseded (Close / new run) — drop
      // Lost or already being written: the held line says so, and the pasted text stays in its box.
      if (out.kind === "skipped" || out.kind === "held") return;
      if (out.kind === "refused" || !out.body.dissect) {
        setAnalyzeErr(out.kind === "refused" && out.body?.error ? out.body.error : "Couldn't dissect that just now. Please try again.");
        return;
      }
      setDissect(out.body.dissect);
    } catch {
      if (seq !== requestSeq.current) return;
      setAnalyzeErr("Couldn't dissect that just now. Please try again.");
    } finally {
      setAnalyzing(false);
    }
  }

  async function askCoach(q: string) {
    const question = q.trim();
    if (!question || asking) return;
    // Capture the thread BEFORE appending this turn — it's the coach's memory of
    // the conversation so far (§3.3 dialogue needs it, or it loops on "what do
    // you think?"). Cap to the last 40 turns to bound payload.
    const priorThread = thread.slice(-40);
    const seq = requestSeq.current; // invalidated by Close / a new dissect / a load
    // A failed ask is taken back out of the thread and its words go back in the box: left in, it was sent to the AI as
    // history on the next ask, beside a "couldn't respond" line it never wrote, and the person had to retype it
    // (review 2026-12-15; the role-play send already did this).
    const turn = { role: "user" as const, text: question };
    const failed = () => {
      setThread((t) => t.filter((x) => x !== turn));
      setQuestion(question);
      setAskError("The coach couldn't respond just now. Your question is back in the box — send it again.");
    };
    setAsking(true);
    setAskError(null);
    setThread((t) => [...t, turn]);
    setQuestion("");
    try {
      const res = await fetch("/api/dissect/ask-coach", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          content: sourceText,
          question,
          userHypothesis: sharedHypothesis ? hypothesis.trim() : undefined,
          problemStatement: dissect?.problem?.statement ?? undefined,
          history: priorThread,
        }),
      });
      if (seq !== requestSeq.current) return; // superseded — don't touch the reset thread
      if (!res.ok) return failed();
      const d = await res.json();
      if (seq !== requestSeq.current) return;
      setThread((t) => [...t, { role: "coach", text: d.reply as string }]);
    } catch {
      if (seq !== requestSeq.current) return;
      failed();
    } finally {
      setAsking(false);
    }
  }

  async function saveTopic() {
    if (saving || !dissect) return;
    const t = title.trim() || dissect.problem.statement.slice(0, 80) || "Untitled dissection";
    const seq = requestSeq.current; // invalidated by Close / a new dissect / a load
    setSaving(true);
    setSaveErr(null);
    try {
      const res = await sendJson("/api/dissect/topics", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: t,
          content: sourceText,
          summary: dissect.summary,
          dissect,
        }),
      });
      if (seq !== requestSeq.current) return; // superseded — don't flip a fresh workspace to "Saved"
      if (res.unknown) {
        // No answer: the topic may be saved already. Say so and read the saved list, so a second press does not make a
        // second copy of the same topic.
        setSaveErr(MAY_HAVE_GONE_THROUGH);
        void loadSavedList();
        return;
      }
      if (!res.ok) {
        // §3.4: a failed save must be VISIBLE, not silent — otherwise the user
        // can't tell "save failed" from "haven't saved yet" and loses the work.
        setSaveErr("Couldn't save the topic. Please try again.");
        return;
      }
      const d = res.j as { id: string };
      setSavedId(d.id);
      void loadSavedList();
    } catch {
      setSaveErr("Couldn't save the topic. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  // Close the topic. An UNSAVED thread is discarded here (pure client state — no
  // server delete, §3.1). A saved topic persists in the list; Close just clears
  // the workspace so a fresh conversation can start.
  function closeTopic() {
    requestSeq.current++; // invalidate any in-flight analyze/ask/load so it can't repopulate
    setSourceText("");
    setDissect(null);
    setThread([]); setAskError(null);
    setHypothesis("");
    setSharedHypothesis(false);
    setQuestion("");
    setTitle("");
    setSavedId(null);
    setSaveErr(null);
    setAnalyzeErr(null);
    setReadonly(false);
    // Move focus to the (now-empty) textarea — the logical next action — so a
    // keyboard user isn't dropped to <body> when the Close button unmounts.
    sourceRef.current?.focus();
  }

  async function loadSaved(id: string) {
    const seq = ++requestSeq.current; // loading supersedes any in-flight analyze/ask
    try {
      const res = await fetch(`/api/dissect/topics/${id}`);
      if (seq !== requestSeq.current) return; // superseded (Close / another load) — drop
      if (!res.ok) {
        setAnalyzeErr(res.status === 404 ? "That saved dissection isn't available." : "Couldn't open that saved dissection. Try again.");
        return;
      }
      const d = await res.json();
      if (seq !== requestSeq.current) return;
      const topic = d.topic as {
        sourceText: string;
        dissect: ConversationDissect | null;
      };
      setSourceText(topic.sourceText);
      setDissect(topic.dissect);
      setThread([]); setAskError(null);
      setSavedId(id);
      setReadonly(true);
      setAnalyzeErr(null);
    } catch {
      if (seq === requestSeq.current) setAnalyzeErr("Couldn't open that saved dissection. Try again.");
    }
  }

  const hasResult = !!dissect;
  const noSignal = hasResult && !dissect!.hasSignal;

  return (
    <div className="mx-auto max-w-5xl px-4 py-6 space-y-6">
      {/* Cross-exam round 59: a dissection is saved only by Save the topic, and the coach's answers never are; marked
          while either is shown. */}
      <UnsavedResult shown={!!dissect && ((dissect.hasSignal && !savedId) || thread.some((t) => t.role === "coach"))} />
      {/* Header */}
      <LearningHint
        as="block"
        category="Dissect · §1"
        title="Dissect a Conversation"
        whatItIs="Paste any conversation and the System summarizes it, then diagnoses the problem inside it — the §1 Living Diagnosis loop pointed at a pasted conversation instead of the team's own event chain. Ask Coach then works the problem out with you."
        why="Not every problem lives in your event stream. A customer thread, a stuck decision, a transcript — bring it here and run the same discipline: identify the problem from what actually occurred (§1.2), see it from the outside (§1.3), earn the root cause before solving (§0)."
        how="Paste the conversation and hit Dissect. Read the problem + the evidence quoted from the text. Open Ask Coach — it asks how YOU would solve it before offering its take with the why (§3.3). It's per-chat: nothing saves unless you Save the topic; Close clears an unsaved one."
        principle="Understanding precedes solving — even for a conversation that isn't yours. The dissect earns the problem; the coach guides you to the solution rather than handing it down."
      >
      <div className="flex items-start gap-3">
        <div className="rounded-xl border border-ember-400/30 bg-ember-400/[0.06] p-2.5">
          <Stethoscope className="w-5 h-5 text-ember-300" aria-hidden />
        </div>
        <div className="flex-1">
          <h1 className="text-xl font-bold text-primary">Dissect a Conversation</h1>
          <p className="text-sm text-secondary mt-0.5 max-w-2xl">
            Paste any conversation. The System summarizes it, then diagnoses the
            problem inside it — and a coach helps you solve it, starting from how{" "}
            <span className="text-primary">you</span> see it.
          </p>
        </div>
        {saved.length > 0 && (
          <div className="hidden sm:flex items-center gap-1.5 text-[11px] text-muted">
            <History className="w-3.5 h-3.5" aria-hidden /> {saved.length} saved
          </div>
        )}
      </div>
      </LearningHint>

      <div className="grid grid-cols-1 lg:grid-cols-[1fr_240px] gap-6">
        <div className="space-y-6 min-w-0">
          {/* Paste + Dissect */}
          <section className="rounded-xl border border-default bg-surface/40 p-4">
            <div className="flex items-baseline justify-between">
              <label className="text-xs font-medium text-secondary uppercase tracking-wide">
                The conversation
              </label>
              {sourceText.length > MAX_SOURCE_CHARS * 0.75 && (
                <span className="text-[11px] text-muted tabular-nums">
                  {sourceText.length.toLocaleString()} /{" "}
                  {MAX_SOURCE_CHARS.toLocaleString()}
                </span>
              )}
            </div>
            <textarea
              ref={sourceRef}
              value={sourceText}
              onChange={(e) => setSourceText(e.target.value)}
              readOnly={readonly}
              maxLength={MAX_SOURCE_CHARS}
              aria-label="The conversation to dissect"
              placeholder="Paste the conversation here — a chat thread, a transcript, an email exchange, anything with a problem in it."
              className="mt-2 w-full h-40 resize-y rounded-lg border border-default bg-surface px-3 py-2 text-sm text-primary placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-ember-400/40"
            />
            <div className="mt-3 flex items-center gap-2">
              {!readonly && (
                <button
                  type="button"
                  onClick={() => void runDissect()}
                  disabled={analyzing || Boolean(analyzeHold)}
                  className="inline-flex items-center gap-2 rounded-lg bg-ember-500 px-4 py-2 text-sm font-semibold text-white hover:bg-ember-400 disabled:opacity-60"
                >
                  {analyzing ? (
                    <Loader2 className="w-4 h-4 animate-spin" aria-hidden />
                  ) : (
                    <Stethoscope className="w-4 h-4" aria-hidden />
                  )}
                  {analyzing ? "Dissecting…" : "Dissect"}
                </button>
              )}
              {(hasResult || sourceText) && (
                <button
                  type="button"
                  onClick={closeTopic}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-default px-3 py-2 text-sm text-secondary hover:text-primary"
                >
                  <X className="w-4 h-4" aria-hidden /> Close the topic
                </button>
              )}
            </div>
            {/* WCAG 4.1.3 status message: the dissection result renders async, so a
                screen-reader user gets no notice it arrived. A short sr-only live
                region announces the STATE change (not the whole result, which would
                re-read the entire summary/evidence/angles on every update). The
                detailed region below stays navigable, unannounced. */}
            <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
              {hasResult && dissect!.hasSignal
                ? "Dissection ready. A problem was identified — review the summary, evidence, root cause, and outside-view angles below."
                : noSignal
                  ? "Analysis complete. No clear problem was found in the conversation you pasted."
                  : ""}
            </div>
            {analyzeErr && (
              <p role="alert" className="mt-2 text-[13px] text-amber-300">
                {analyzeErr}
              </p>
            )}
            {analyzeHold && !analyzing && (
              <p role="status" className="mt-2 text-[13px] text-amber-300">{heldRunLine(analyzeHold, "The dissection")}</p>
            )}
            {analyzeRun.freed === analyzeKey && !analyzeHold && !analyzing && (
              <p role="alert" className="mt-2 text-[13px] text-amber-300">
                {freedRunLine("The dissection")} Press Dissect to ask again.
              </p>
            )}
          </section>

          {/* Honest empty state (§3.4) */}
          {noSignal && (
            <section className="rounded-xl border border-default bg-surface/40 p-4">
              <p className="text-sm text-secondary">
                There isn&apos;t a clear problem to diagnose in what you pasted —
                or there wasn&apos;t enough to go on. (The System won&apos;t invent
                a problem that isn&apos;t there.) Add more of the conversation and
                dissect again — or just ask the coach about it below.
              </p>
            </section>
          )}

          {/* Dissection */}
          {hasResult && dissect!.hasSignal && (
            <section className="space-y-4">
              {dissect!.summary && (
                <div className="rounded-xl border border-default bg-surface/40 p-4">
                  <h2 className="text-xs font-medium text-secondary uppercase tracking-wide flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5" aria-hidden /> Summary
                  </h2>
                  <p className="mt-1.5 text-sm text-primary leading-relaxed">
                    {dissect!.summary}
                  </p>
                </div>
              )}

              <LearningHint
                as="block"
                category="Dissect · §3.2"
                title="The problem"
                whatItIs="The core problem the System diagnosed from the pasted conversation, with why it matters. It's earned from evidence quoted out of the text (below), not asserted — the §3.2 Understanding Gate applied to a paste: no problem without supporting signal."
                why="A problem named before it's understood is the most expensive kind of work. Stating it explicitly, grounded in the actual words of the conversation, is what makes the solving that follows honest instead of a guess."
                how="Read it against the evidence beneath it. If it doesn't match what you saw, that's signal — add more of the conversation and dissect again, or take it to Ask Coach and push back. You render the final verdict, not the System (§3.3)."
                principle="Understanding precedes solving. The problem statement is the understanding, made explicit and challengeable."
              >
              <div className="rounded-xl border border-ember-400/30 bg-ember-400/[0.05] p-4">
                <h2 className="text-xs font-medium text-ember-300 uppercase tracking-wide">
                  The problem
                </h2>
                <p className="mt-1.5 text-base font-semibold text-primary">
                  {dissect!.problem.statement}
                </p>
                {dissect!.problem.whyItMatters && (
                  <p className="mt-1 text-sm text-secondary">
                    {dissect!.problem.whyItMatters}
                  </p>
                )}
              </div>
              </LearningHint>

              {dissect!.evidence.length > 0 && (
                <div className="rounded-xl border border-default bg-surface/40 p-4">
                  <h2 className="text-xs font-medium text-secondary uppercase tracking-wide flex items-center gap-1.5">
                    <Quote className="w-3.5 h-3.5" aria-hidden /> Evidence from the conversation
                  </h2>
                  <ul className="mt-2 space-y-2.5">
                    {dissect!.evidence.map((e, i) => (
                      <li key={i} className="text-sm">
                        <p className="text-primary">{e.observation}</p>
                        <p className="mt-0.5 text-[13px] text-muted border-l-2 border-default pl-2 italic">
                          &ldquo;{e.excerpt}&rdquo;
                        </p>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {dissect!.rootCause && (
                  <div className="rounded-xl border border-default bg-surface/40 p-4">
                    <h2 className="text-xs font-medium text-secondary uppercase tracking-wide">
                      Root cause
                    </h2>
                    <p className="mt-1.5 text-sm text-primary leading-relaxed">
                      {dissect!.rootCause}
                    </p>
                  </div>
                )}
                {dissect!.outsideView && (
                  <div className="rounded-xl border border-default bg-surface/40 p-4">
                    <h2 className="text-xs font-medium text-secondary uppercase tracking-wide flex items-center gap-1.5">
                      <Eye className="w-3.5 h-3.5" aria-hidden /> Outside view
                    </h2>
                    <p className="mt-1.5 text-sm text-primary leading-relaxed">
                      {dissect!.outsideView}
                    </p>
                  </div>
                )}
              </div>

              {dissect!.anglesToConsider.length > 0 && (
                <div className="rounded-xl border border-default bg-surface/40 p-4">
                  <h2 className="text-xs font-medium text-secondary uppercase tracking-wide flex items-center gap-1.5">
                    <Lightbulb className="w-3.5 h-3.5" aria-hidden /> Angles to consider
                  </h2>
                  <p className="text-[11px] text-muted mt-0.5">
                    Directions to weigh — not instructions. You decide.
                  </p>
                  <ul className="mt-2 space-y-2">
                    {dissect!.anglesToConsider.map((a, i) => (
                      <li key={i} className="text-sm">
                        <span className="text-primary font-medium">{a.angle}</span>
                        {a.why && <span className="text-secondary"> — {a.why}</span>}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Save the topic */}
              <div className="rounded-xl border border-default bg-surface/40 p-4">
                {savedId ? (
                  <p className="text-sm text-emerald-300 inline-flex items-center gap-1.5">
                    <Check className="w-4 h-4" aria-hidden /> Saved to your dissections.
                  </p>
                ) : readonly ? (
                  <p className="text-[13px] text-muted">
                    Viewing a saved dissection.
                  </p>
                ) : (
                  <div className="flex flex-col sm:flex-row gap-2 sm:items-center">
                    <input
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      aria-label="Name this topic"
                      placeholder="Name this topic (optional)"
                      className="flex-1 rounded-lg border border-default bg-surface px-3 py-2 text-sm text-primary placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-ember-400/40"
                    />
                    <button
                      type="button"
                      onClick={saveTopic}
                      disabled={saving}
                      className="inline-flex items-center justify-center gap-2 rounded-lg border border-ember-400/40 px-4 py-2 text-sm font-semibold text-ember-200 hover:bg-ember-400/10 disabled:opacity-60"
                    >
                      {saving ? (
                        <Loader2 className="w-4 h-4 animate-spin" aria-hidden />
                      ) : (
                        <Save className="w-4 h-4" aria-hidden />
                      )}
                      Save the topic
                    </button>
                  </div>
                )}
                {saveErr && (
                  <p role="alert" className="mt-2 text-[13px] text-amber-300">
                    {saveErr}
                  </p>
                )}
              </div>
            </section>
          )}

          {/* Ask Coach — available after ANY analyzed paste, even when no problem
              was diagnosed (founder 2026-07-07: "any questions pertaining to the
              context of the conversation"). Grounded in the paste regardless. */}
          {dissect && (
            <section className="space-y-4">
              <LearningHint
                as="block"
                category="Dissect · §3.3"
                title="Ask Coach"
                whatItIs="A coach that helps you solve the problem — or answer any question about the pasted conversation. It's grounded in the exact text you pasted and won't invent anything that isn't there (§3.4)."
                why="Guide, don't overtake (§3.3, non-negotiable): the coach asks how YOU would solve it before offering its own take. Making you a participant in the diagnosis transfers capability instead of creating dependence — and makes an accurate-but-unwelcome insight survivable."
                how="Optionally share how you'd approach it first — the coach builds on your thinking rather than talking past it. Then ask anything. It answers with the how and, more importantly, the WHY, pointing to specific moments in the conversation."
                principle="The reasoning is the transferable asset, not the answer. A coach that hands down solutions creates dependence; one that guides you to your own builds capability."
              >
              <div className="rounded-xl border border-default bg-surface/40 p-4">
                <h2 className="text-sm font-semibold text-primary flex items-center gap-1.5">
                  <MessageCircleQuestion className="w-4 h-4 text-ember-300" aria-hidden />
                  Ask Coach
                </h2>
                <p className="text-[12px] text-muted mt-0.5">
                  {dissect!.guidingQuestion
                    ? dissect!.guidingQuestion
                    : dissect!.hasSignal
                      ? "How would you approach this? The coach starts from your thinking."
                      : "No clear problem was diagnosed — but you can still ask the coach anything about this conversation."}
                </p>

                {/* §3.3 — invite the user's own thinking first */}
                {!sharedHypothesis && thread.length === 0 && (
                  <div className="mt-3 rounded-lg border border-ember-400/20 bg-ember-400/[0.04] p-3">
                    <label className="text-[11px] font-medium text-ember-200 uppercase tracking-wide">
                      How would you solve it? (optional, but the coach builds on this)
                    </label>
                    <textarea
                      value={hypothesis}
                      onChange={(e) => setHypothesis(e.target.value)}
                      aria-label="How you would solve the problem"
                      placeholder="Your read on the problem and how you'd tackle it…"
                      className="mt-1.5 w-full h-20 resize-y rounded-lg border border-default bg-surface px-3 py-2 text-sm text-primary placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-ember-400/40"
                    />
                    <button
                      type="button"
                      onClick={() => setSharedHypothesis(true)}
                      disabled={!hypothesis.trim()}
                      className="mt-2 text-[12px] font-medium text-ember-300 hover:text-ember-200 disabled:opacity-50"
                    >
                      Share my thinking with the coach →
                    </button>
                  </div>
                )}

                {/* Thread */}
                {thread.length > 0 && (
                  <div className="mt-3 space-y-3" aria-live="polite">
                    {thread.map((t, i) => (
                      <div
                        key={i}
                        className={t.role === "user" ? "text-right" : "text-left"}
                      >
                        <div
                          className={
                            t.role === "user"
                              ? "inline-block rounded-lg bg-ember-500/15 border border-ember-400/20 px-3 py-2 text-sm text-primary max-w-[85%] text-left"
                              : "inline-block rounded-lg bg-surface border border-default px-3 py-2 text-sm text-primary max-w-[90%]"
                          }
                        >
                          {t.role === "coach" && (
                            <span className="block text-[10px] uppercase tracking-wide text-ember-300 mb-0.5">
                              Coach
                            </span>
                          )}
                          <span className="whitespace-pre-wrap leading-relaxed">
                            {t.text}
                          </span>
                        </div>
                      </div>
                    ))}
                    <div ref={threadEndRef} />
                  </div>
                )}

                {/* Ask input */}
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void askCoach(question);
                  }}
                  className="mt-3 flex items-center gap-2"
                >
                  <input
                    value={question}
                    onChange={(e) => setQuestion(e.target.value)}
                    aria-label="Ask the coach a question"
                    placeholder="Ask the coach how to solve it, or anything about the conversation…"
                    className="flex-1 rounded-lg border border-default bg-surface px-3 py-2 text-sm text-primary placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-ember-400/40"
                  />
                  <button
                    type="submit"
                    disabled={asking || !question.trim()}
                    aria-label="Send to coach"
                    className="inline-flex items-center gap-1.5 rounded-lg bg-ember-500 px-3 py-2 text-sm font-semibold text-white hover:bg-ember-400 disabled:opacity-60"
                  >
                    {asking ? (
                      <Loader2 className="w-4 h-4 animate-spin" aria-hidden />
                    ) : (
                      <Send className="w-4 h-4" aria-hidden />
                    )}
                  </button>
                </form>
                {askError && <p role="alert" className="mt-2 text-xs text-red-500">{askError}</p>}
              </div>
              </LearningHint>
            </section>
          )}
        </div>

        {/* Saved dissections */}
        <aside className="space-y-2">
          <h2 className="text-xs font-medium text-secondary uppercase tracking-wide flex items-center gap-1.5">
            <History className="w-3.5 h-3.5" aria-hidden /> Saved dissections
          </h2>
          {savedFailed && saved.length === 0 ? (
            <LoadFailedLine onRetry={() => loadSavedList()} className="text-[12px] text-amber-700 dark:text-amber-300">
              Couldn&apos;t load your saved dissections.
            </LoadFailedLine>
          ) : saved.length === 0 ? (
            <p className="text-[12px] text-muted">
              Nothing saved yet. Dissect a conversation, then Save the topic to keep
              it here.
            </p>
          ) : (
            <ul className="space-y-1.5">
              {saved.map((s) => (
                <li key={s.id}>
                  <button
                    type="button"
                    onClick={() => loadSaved(s.id)}
                    className={
                      "w-full text-left rounded-lg border px-3 py-2 text-[13px] hover:border-ember-400/40 " +
                      (savedId === s.id
                        ? "border-ember-400/40 bg-ember-400/[0.05] text-primary"
                        : "border-default text-secondary")
                    }
                  >
                    {s.title}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </aside>
      </div>
    </div>
  );
}
