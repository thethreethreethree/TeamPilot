"use client";

import { PromptLibrary } from "@/components/remote-sales/PromptLibrary";
import { CALL_QUICK_START } from "@/lib/coach/remote/promptLibrary";
import { useCallback, useEffect, useRef, useState } from "react";
import LoadFailedLine from "@/components/ui/LoadFailedLine";
import { SUPERSEDED, useLatestOnly } from "@/lib/hooks/useLatestOnly";
import {
  FileText,
  MessageCircleQuestion,
  Microscope,
  Loader2,
} from "lucide-react";
import { LoadingButton } from "@/components/sales-coach/ui/LoadingButton";
import { CitedAnswer, citedPlainText, type Citation } from "@/components/sales-coach/CitedAnswer";
import { CopyAnswer } from "@/components/sales-coach/CopyAnswer";
import { LearningHint } from "@/components/learning/LearningHint";
import { ExpertOnly } from "@/components/experience/ExpertOnly";
import {
  PivotAndScores,
  type PivotMoment,
  type SalesMoment,
  type SalesIntel,
} from "@/components/sales-coach/PivotAndScores";
import { errorText } from "@/lib/http/errorText";
import { plainBrief } from "@/lib/coach/v5/briefText";
import { namingSignedOut } from "@/lib/http/signedOut";

/**
 * SessionCoachTools — C.A.R.E features applied to a Live Sales Coach
 * session (founder spec): Summarize, Ask coach, Dissect. Each reuses the
 * existing engine (§A21/§A13):
 *   - summarize  → /api/coach/sales-session/[id]/summarize
 *   - ask coach  → /api/coach/sales-session/[id]/ask-coach
 *   - dissect    → /api/coach/sales-session/dissect
 *
 * Spawn task + Decision dialogue were removed from this surface (founder
 * 2026-07-03). Their engines/routes are untouched — only the entry points
 * here are gone, so nothing else that calls those routes breaks (§1.5).
 */

type Tool = "summarize" | "ask" | "dissect" | null;
type DissectView = {
  hasSignal: boolean;
  strengths: { point: string; example: string; why: string }[];
  growthAreas: { opportunity: string; nextStep: string; why: string }[];
  standoutStrategy: { name: string; example: string; why: string } | null;
  overall?: string;
  /** WHICH empty this was (3828776b). Absent on a read stored before 2026-09-10. */
  emptyShape?: string;
};

/** The shapes that mean the COACH failed, not the call. Mirrors the app's `capture-issue.ts`. */
const COACH_FAILED = new Set(["llm_empty", "unparsable", "threw"]);

/**
 * What to say when a dissect comes back with nothing.
 *
 * THIS USED TO SAY "Not enough of your side of the conversation to teach from yet." — the exact sentence
 * this project already withdrew from the mobile app, because it is FALSE for most of these calls and it
 * reads as a judgement of the rep. Measured on production 2026-09-10: the sessions whose dissect comes
 * back empty are the LONGER ones — median 691 transcript words against 357 for the ones that succeed.
 * Thin content would be SHORT. Telling somebody their 691-word conversation was not enough of a
 * conversation is both wrong and discouraging, and it was still being said here.
 *
 * The coach now records which empty it hit, and the POST returns it, so this can say the true thing.
 */
export function emptyDissectMessage(shape: string | undefined): string {
  if (shape === "provider_unavailable") {
    return "The AI coach is unavailable right now, so nothing was written. Your recording is saved. Try again in a few minutes.";
  }
  if (shape && COACH_FAILED.has(shape)) {
    return "The coach started reading this call and stopped before it produced anything. The recording is fine — this is the write-up failing, and running it again usually works.";
  }
  if (shape === "no_agent_turns") {
    return "Your side of this call was not captured, so there is nothing to teach from. Re-labelling the speakers can recover it.";
  }
  if (shape === "no_strengths") {
    return "The coach read this call through and did not find a moment it could teach from. That is about this conversation, not about you.";
  }
  // No shape: an older read, or a shape we do not recognise. Say what is certainly true and nothing more.
  return "The coach ran and produced nothing for this call. Running it again often works.";
}

export function SessionCoachTools({
  sessionId,
  onSeek,
}: {
  sessionId: string;
  /** RSS Phase 6: plays the call from a cited moment (the page's player). Absent → citations link instead. */
  onSeek?: (seconds: number) => void;
}) {
  const [tool, setTool] = useState<Tool>(null);

  return (
    <section className="rounded-xl border border-default bg-surface-raised p-4">
      <h2 className="text-sm font-semibold text-primary mb-3">Coach tools</h2>
      <div className="flex flex-wrap gap-2">
        <LearningHint
          as="inline-block"
          category="Sales Coach · Coach tools"
          title="Summarize"
          whatItIs="Generates a concise recap of this session — what happened, start to finish."
          why="After a call, the details blur fast. A summary gives you the shape of the conversation to reflect on before you dissect the specifics."
          how="Open it, then run the summary. Re-run any time the transcript changes."
          principle="You can't learn from a call you can't remember."
        >
        <ToolButton
          icon={FileText}
          label="Summarize"
          active={tool === "summarize"}
          onClick={() => setTool(tool === "summarize" ? null : "summarize")}
        />
        </LearningHint>
        <LearningHint
          as="inline-block"
          category="Sales Coach · Coach tools"
          title="Ask coach"
          whatItIs="Opens a box to ask the coach a specific question about this call and get an answer grounded in what was said."
          why="General advice is cheap; advice about your actual conversation is where growth happens. This is where you interrogate the moments that mattered."
          how="Ask something concrete — 'How could I have handled the price objection?' — and read the reasoning, not just the verdict."
          principle="The sharpest lessons come from your own real moments, questioned honestly."
        >
        <ToolButton
          icon={MessageCircleQuestion}
          label="Ask coach"
          active={tool === "ask"}
          onClick={() => setTool(tool === "ask" ? null : "ask")}
        />
        </LearningHint>
        <LearningHint
          as="inline-block"
          category="Sales Coach · Coach tools"
          title="Dissect"
          whatItIs="Runs a deep, full-conversation teaching evaluation — strengths, growth areas, and your standout strategy."
          why="A summary tells you what happened; a dissect tells you what to repeat and what to change. It's the heaviest analysis, reasoned from your coaching methodology."
          how="Run it once the call has enough of your side to teach from. It reads back the last one for free, so you can revisit without re-spending."
          principle="Growth compounds when you name what worked, not just what went wrong."
        >
        <ToolButton
          icon={Microscope}
          label="Dissect"
          active={tool === "dissect"}
          onClick={() => setTool(tool === "dissect" ? null : "dissect")}
        />
        </LearningHint>
      </div>

      {tool === "summarize" && <SummarizePanel sessionId={sessionId} />}
      {tool === "ask" && <AskCoachPanel sessionId={sessionId} onSeek={onSeek} />}
      {tool === "dissect" && <DissectPanel sessionId={sessionId} />}
    </section>
  );
}

function ToolButton({
  icon: Icon,
  label,
  active,
  onClick,
}: {
  icon: typeof FileText;
  label: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`inline-flex items-center gap-1.5 text-xs px-3 py-2 rounded-lg border transition-colors ${
        active
          ? "border-ember-400/50 bg-ember-400/10 text-brand"
          : "border-default text-secondary hover:text-primary"
      }`}
    >
      <Icon className="w-3.5 h-3.5" aria-hidden />
      {label}
    </button>
  );
}

function PanelBox({ children }: { children: React.ReactNode }) {
  return (
    <div className="mt-3 rounded-lg border border-default bg-base/40 p-3">
      {children}
    </div>
  );
}

/**
 * Dissect — a deep, full-conversation teaching evaluation. Reads back the
 * last one on open (no LLM cost), runs/re-runs on demand. Standout strategy
 * is shown FIRST as the thing to repeat; strengths before growth (tone law,
 * §A18 — not a scorecard).
 */
function DissectPanel({ sessionId }: { sessionId: string }) {
  const [loading, setLoading] = useState(false);
  // Re-entrancy latch: run() POSTs a dissect, which server-side does a RAW append-only events.insert
  // (runAndStoreDissect → events; no dedup). `loading` state + a disabled button both need a re-render, so
  // two fast clicks would store TWO dissect events for one session — unrecoverable append-only rows.
  // (NOTE, verified in salesElo.getAgentEloGames: ELO dedups by session and takes the LATEST dissect, so a
  // duplicate does NOT skew the rating — the harm is pollution of the immutable event log, not ELO. Still
  // worth preventing: duplicate immutable rows are wrong and any per-event analysis must then dedup.) A ref
  // updates synchronously so the second click short-circuits. See reference_append_only_double_write_react_flag_guard.
  const runningRef = useRef(false);
  const [dissect, setDissect] = useState<DissectView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [readFailed, setReadFailed] = useState(false);

  // A failed read of a saved dissect is said (2026-11-23), not shown as "run a dissect". Try again reads the stored
  // one again, at no cost (2026-12-24 sweep: the line said to refresh). Only the newest read lands, and running a
  // dissect drops a read still on its way, so an older stored one can't replace the fresh run.
  const latestRead = useLatestOnly();
  const readSaved = useCallback(async () => {
    const isLatest = latestRead();
    try {
      const r = await fetch(`/api/coach/sales-session/dissect?sessionId=${sessionId}`);
      if (!r.ok) throw new Error(String(r.status));
      const d = await r.json();
      if (!isLatest()) return SUPERSEDED;
      if (d?.dissect) setDissect(d.dissect as DissectView);
      setReadFailed(false);
    } catch {
      if (!isLatest()) return SUPERSEDED;
      setReadFailed(true);
    } finally {
      if (isLatest()) setLoaded(true);
    }
  }, [sessionId, latestRead]);
  useEffect(() => {
    void readSaved();
  }, [readSaved]);

  const run = async () => {
    if (runningRef.current) return;
    runningRef.current = true;
    latestRead();
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/coach/sales-session/dissect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId }),
      });
      if (!res.ok) {
        const b = namingSignedOut(res.status, await res.json().catch(() => null));
        throw new Error(b?.error ?? "Failed.");
      }
      const d = await res.json();
      setDissect((d.dissect as DissectView) ?? null);
      if (!d.dissect?.hasSignal) {
        setError(emptyDissectMessage((d.dissect as DissectView | null)?.emptyShape));
      }
    } catch (e) {
      setError(errorText(e, "Couldn't run the dissect."));
    } finally {
      setLoading(false);
      runningRef.current = false;
    }
  };

  const hasContent = dissect?.hasSignal;

  return (
    <PanelBox>
      <div className="flex items-center justify-between gap-2 mb-2">
        <p className="text-xs text-secondary">
          A deep, full-conversation evaluation — what you did well, where to
          grow, and your standout strategy.
        </p>
        <LoadingButton
          pending={loading}
          onClick={() => void run()}
          icon={<Microscope className="w-3.5 h-3.5" aria-hidden />}
          className="inline-flex items-center gap-1.5 shrink-0 bg-ember-400 hover:bg-ember-500 disabled:opacity-50 text-[#09090B] text-xs font-semibold px-3 py-1.5 rounded-lg"
        >
          {hasContent ? "Re-run" : "Dissect"}
        </LoadingButton>
      </div>

      {error && <p role="alert" className="text-xs text-amber-300">{error}</p>}

      {readFailed && !hasContent && !loading && !error && (
        <LoadFailedLine onRetry={readSaved} className="text-[11px] text-muted">Couldn&apos;t load this call&apos;s saved dissect. You can also run it again.</LoadFailedLine>
      )}
      {!hasContent && loaded && !readFailed && !loading && !error && (
        <p className="text-[11px] text-muted">
          Run a dissect once the conversation has enough of your side to teach
          from. It reasons from your coaching methodology.
        </p>
      )}

      {hasContent && (
        <div className="space-y-4 mt-1">
          {dissect.standoutStrategy && (
            <div className="rounded-lg border border-ember-400/40 bg-ember-400/[0.06] p-3">
              <p className="text-[10px] uppercase tracking-widest text-brand font-bold mb-1">
                Your standout strategy
              </p>
              <p className="text-sm font-semibold text-primary">
                {dissect.standoutStrategy.name}
              </p>
              <ExpertOnly>
                {dissect.standoutStrategy.example && (
                  <p className="text-xs text-secondary italic mt-1">
                    &ldquo;{dissect.standoutStrategy.example}&rdquo;
                  </p>
                )}
                {dissect.standoutStrategy.why && (
                  <p className="text-xs text-secondary mt-1">
                    {dissect.standoutStrategy.why}
                  </p>
                )}
              </ExpertOnly>
            </div>
          )}

          {dissect.strengths.length > 0 && (
            <div>
              <p className="text-[10px] uppercase tracking-widest text-emerald-300 font-bold mb-2">
                What you did well
              </p>
              <div className="space-y-2.5">
                {dissect.strengths.map((s, i) => (
                  <div key={i} className="text-xs">
                    <p className="text-primary font-medium">{s.point}</p>
                    {/* Standard (0110): the point is the takeaway; the quote +
                        reasoning are the "explanation" the founder asked to
                        simplify away. Expert sees them; Standard sees just the
                        point. Switch to Expert for the full dissect. */}
                    <ExpertOnly>
                      {s.example && (
                        <p className="text-muted italic mt-0.5">
                          &ldquo;{s.example}&rdquo;
                        </p>
                      )}
                      {s.why && (
                        <p className="text-secondary mt-0.5">{s.why}</p>
                      )}
                    </ExpertOnly>
                  </div>
                ))}
              </div>
            </div>
          )}

          {dissect.growthAreas.length > 0 && (
            <div>
              <p className="text-[10px] uppercase tracking-widest text-amber-300 font-bold mb-2">
                Opportunities to grow
              </p>
              <div className="space-y-2.5">
                {dissect.growthAreas.map((g, i) => (
                  <div key={i} className="text-xs">
                    <p className="text-primary font-medium">{g.opportunity}</p>
                    {g.nextStep && (
                      <p className="text-secondary mt-0.5">
                        <span className="text-brand">Try next:</span> {g.nextStep}
                      </p>
                    )}
                    <ExpertOnly>
                      {g.why && <p className="text-muted mt-0.5">{g.why}</p>}
                    </ExpertOnly>
                  </div>
                ))}
              </div>
            </div>
          )}

          {dissect.overall && (
            <p className="text-xs text-secondary leading-relaxed border-t border-default pt-3">
              {dissect.overall}
            </p>
          )}
        </div>
      )}
    </PanelBox>
  );
}

function SummarizePanel({ sessionId }: { sessionId: string }) {
  const [loading, setLoading] = useState(true);
  const [summary, setSummary] = useState<string | null>(null);
  const [pivot, setPivot] = useState<PivotMoment | null>(null);
  const [moments, setMoments] = useState<SalesMoment[]>([]);
  const [intel, setIntel] = useState<SalesIntel | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const apply = useCallback((d: Record<string, unknown>) => {
    setSummary((d.summary as string | null) ?? null);
    setPivot((d.pivot as PivotMoment | null) ?? null);
    setMoments(Array.isArray(d.moments) ? (d.moments as SalesMoment[]) : []);
    setIntel((d.intel as SalesIntel | null) ?? null);
    setLoaded(true);
  }, []);

  // Generate (POST) — the LLM run. Used when nothing is stored yet AND for the
  // explicit "Re-summarize".
  const generate = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/coach/sales-session/${sessionId}/summarize`, {
        method: "POST",
      });
      const d = namingSignedOut(res.status, await res.json());
      if (!res.ok) throw new Error(d.error ?? `HTTP ${res.status}`);
      apply(d);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setLoading(false);
    }
  }, [sessionId, apply]);

  // Founder 2026-07-07 (§1.5.1 / AMD-006 L3 — remove the unnecessary intermediate
  // step): opening the Summarize tab ACTIVATES the feature. Read back an existing
  // summary first (cheap GET, no LLM); only generate (POST) if none exists yet.
  // No separate "Summarize this session" button.
  // A failed read is not "nothing stored" (review 2026-12-15): it used to fall through to generate(), a paid run over
  // a summary that may exist. It now says so; Try again re-reads, it does not generate.
  const [readFailed, setReadFailed] = useState(false);
  const [readNonce, setReadNonce] = useState(0);
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch(
          `/api/coach/sales-session/${sessionId}/summarize`
        );
        if (cancelled) return;
        if (!res.ok) {
          setReadFailed(true);
          setLoading(false);
          return;
        }
        setReadFailed(false);
        const d = await res.json();
        if (cancelled) return;
        if (
          d.summary ||
          (Array.isArray(d.moments) && d.moments.length) ||
          d.pivot ||
          d.intel
        ) {
          apply(d);
          setLoading(false);
          return;
        }
        if (!cancelled) await generate();
      } catch {
        if (!cancelled) {
          setReadFailed(true);
          setLoading(false);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [sessionId, apply, generate, readNonce]);

  return (
    <PanelBox>
      {loading && !loaded && (
        <p className="inline-flex items-center gap-1.5 text-xs text-tertiary">
          <Loader2 className="h-3.5 w-3.5 animate-spin" /> Summarizing this
          session…
        </p>
      )}
      {readFailed && (
        <p role="alert" className="text-xs text-amber-300">
          Couldn&apos;t load the summary.{" "}
          <button
            type="button"
            onClick={() => {
              setLoading(true);
              setReadNonce((n) => n + 1);
            }}
            className="underline hover:no-underline"
          >
            Try again
          </button>
        </p>
      )}
      {error && (
        <p role="alert" className="text-xs text-amber-300">
          {error}{" "}
          <button
            type="button"
            onClick={() => void generate()}
            className="underline hover:no-underline"
          >
            Try again
          </button>
        </p>
      )}
      {summary && (
        <p className="text-xs text-secondary leading-relaxed whitespace-pre-wrap">
          {plainBrief(summary)}
        </p>
      )}
      {/* A null summary after a completed run is ALWAYS a model failure/timeout here — the route 400s an empty
          transcript, so a reachable summary is never genuinely empty. Signal it (§3.4 honest-empty) instead of
          a blank panel with no error; the timeline/scores below still render if THEY succeeded (partial success). */}
      {loaded && !loading && !error && !summary && (
        <p className="text-xs text-amber-300">
          The summary couldn&apos;t be generated (the model may have timed out).{" "}
          <button
            type="button"
            onClick={() => void generate()}
            className="underline hover:no-underline"
          >
            Try again
          </button>
        </p>
      )}
      {/* Founder 2026-07-07: the Conversation Timeline + Pivot Moment + private
          scores at the END of the summary, via the shared component (§A13/§A21). */}
      {loaded && (
        <PivotAndScores
          sessionId={sessionId}
          pivot={pivot}
          moments={moments}
          intel={intel}
        />
      )}
      {loaded && (
        <LoadingButton
          pending={loading}
          onClick={() => void generate()}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-brand hover:text-ember-400 disabled:opacity-60"
        >
          Re-summarize
        </LoadingButton>
      )}
    </PanelBox>
  );
}

/**
 * Ask Coach — multi-turn and saved (RSS Phase 6, Gong F13.8/F13.9). Each answer's [n] citations are time chips that
 * play the call from that line. Earlier chats on this call are listed and can be continued. Chats are the asker's own.
 */
type AskTurn = { role: "user" | "coach"; content: string; citations: Citation[] };
type SavedChat = { id: string; title: string; turns: AskTurn[] };

function AskCoachPanel({ sessionId, onSeek }: { sessionId: string; onSeek?: (seconds: number) => void }) {
  const [question, setQuestion] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [chatId, setChatId] = useState<string | null>(null);
  const [turns, setTurns] = useState<AskTurn[]>([]);
  const [saved, setSaved] = useState<SavedChat[]>([]);
  const [savedFailed, setSavedFailed] = useState(false);

  // Earlier questions that can't be loaded are said, not shown as none (2026-11-23), with Try again (2026-12-24).
  const latestSaved = useLatestOnly();
  const loadSaved = useCallback(async () => {
    const isLatest = latestSaved();
    try {
      const r = await fetch(`/api/coach/remote/ask?sessionId=${encodeURIComponent(sessionId)}`);
      if (!r.ok) throw new Error(String(r.status));
      const j = (await r.json()) as { available?: boolean; chats?: SavedChat[] } | null;
      if (!isLatest()) return SUPERSEDED;
      if (j?.available) setSaved(j.chats ?? []);
      setSavedFailed(false);
    } catch {
      if (!isLatest()) return SUPERSEDED;
      setSavedFailed(true);
    }
  }, [sessionId, latestSaved]);
  useEffect(() => {
    void loadSaved();
  }, [loadSaved]);

  const ask = async (override?: string) => {
    const q = (override ?? question).trim();
    if (q.length < 3) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/coach/sales-session/${sessionId}/ask-coach`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: q, ...(chatId ? { chatId } : {}) }),
      });
      const d = namingSignedOut(res.status, await res.json()) as { answer?: string | null; chatId?: string | null; citations?: Citation[]; suppressed?: boolean; error?: string };
      if (!res.ok) throw new Error(d.error ?? `HTTP ${res.status}`);
      setTurns((t) => [
        ...t,
        { role: "user", content: q, citations: [] },
        { role: "coach", content: d.answer ?? "The coach isn't answering on this account right now.", citations: d.citations ?? [] },
      ]);
      if (d.chatId) setChatId(d.chatId);
      // Only a box still holding the question asked is cleared: a follow-up typed while the coach answered stays.
      setQuestion((cur) => (cur.trim() === q ? "" : cur));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setLoading(false);
    }
  };

  const thread = (
    <div className="mt-2 space-y-2">
      {turns.map((t, i) =>
        t.role === "user" ? (
          <p key={i} className="text-xs font-semibold text-primary">You: {t.content}</p>
        ) : (
          <div key={i}>
            <CitedAnswer text={t.content} citations={t.citations} onSeek={onSeek} />
            <CopyAnswer text={citedPlainText(t.content, t.citations)} />
          </div>
        )
      )}
    </div>
  );

  return (
    <PanelBox>
      <LearningHint
        as="block"
        category="Sales Coach · Coach tools"
        title="Your question to the coach"
        whatItIs="The box where you type what you want to understand about this specific call."
        why="The quality of the answer follows the quality of the question. A vague ask gets a vague lesson; a pointed one — a named objection, a specific stall — gets something you can actually use next time."
        how="Write one concrete question about a real moment in the call. The coach answers from the transcript, not from generic sales advice."
        principle="Ask about the moment that stung — that's where the learning is."
      >
      <textarea aria-label={chatId ? "Ask a follow-up…" : "Ask the coach about this call — e.g. 'How could I have handled the price objection?'"}
        value={question}
        onChange={(e) => setQuestion(e.target.value)}
        placeholder={chatId ? "Ask a follow-up…" : "Ask the coach about this call — e.g. 'How could I have handled the price objection?'"}
        rows={2}
        className="w-full text-xs bg-base border border-default rounded-lg px-3 py-2 text-primary placeholder:text-muted focus:outline-none focus:border-strong resize-none"
      />
      </LearningHint>
      <LoadingButton
        pending={loading}
        onClick={() => void ask()}
        disabled={question.trim().length < 3}
        className="mt-2 inline-flex items-center gap-1.5 text-xs font-semibold text-brand hover:text-ember-400 disabled:opacity-50"
      >
        Ask
      </LoadingButton>
      {/* C-CI-27: quick-start chips — one click asks it, as on a deal's Ask; the rest are in the library below. */}
      {turns.length === 0 && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {CALL_QUICK_START.map((p) => (
            <button key={p.id} type="button" title={p.text} disabled={loading} onClick={() => { setQuestion(p.text); void ask(p.text); }}
              className="rounded-full border border-default px-2 py-0.5 text-[11px] text-secondary hover:text-primary disabled:opacity-50">
              {p.title}
            </button>
          ))}
        </div>
      )}
      {!loading && turns.length === 0 && <PromptLibrary scope="call" onPick={setQuestion} />}
      {error && <p role="alert" className="text-xs text-amber-300 mt-2">{error}</p>}
      {thread}
      {chatId && (
        <button type="button" onClick={() => { setChatId(null); setTurns([]); }} className="mt-2 text-[11px] text-muted hover:text-primary">
          Start a new question
        </button>
      )}
      {savedFailed && turns.length === 0 && (
        <LoadFailedLine onRetry={loadSaved} className="text-[11px] text-muted">Couldn&apos;t load your earlier questions on this call.</LoadFailedLine>
      )}
      {saved.length > 0 && turns.length === 0 && (
        <div className="mt-3 border-t border-default pt-2">
          <p className="text-[11px] text-muted mb-1">Your earlier questions on this call</p>
          {saved.map((c) => (
            <button key={c.id} type="button" onClick={() => { setChatId(c.id); setTurns(c.turns); }}
              className="block w-full truncate text-left text-xs text-brand hover:underline">
              {c.title}
            </button>
          ))}
        </div>
      )}
    </PanelBox>
  );
}

