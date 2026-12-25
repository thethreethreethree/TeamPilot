"use client";

import { useCallback, useEffect, useState } from "react";
import {
  BookOpen,
  Hourglass,
  Loader2,
  ShieldCheck,
  Sparkles,
  TriangleAlert,
} from "lucide-react";
import TopBar from "@/components/layout/TopBar";
import { LearningHint } from "@/components/learning/LearningHint";
import LoadFailedLine from "@/components/ui/LoadFailedLine";
import { isSignedOut, SIGNED_OUT } from "@/lib/http/signedOut";

/**
 * /dashboard/my-growth — §3.6 make-learning-visible surface.
 *
 * Cross-conversation memory has been working invisibly since the
 * cross-conversation-memory commit — every analyze fires a chain
 * event, the Coach reads its own pattern history when forming the
 * next response. §3.6 says: continuous adaptation the user cannot
 * perceive is indistinguishable from stagnation. This page is the
 * perception surface.
 *
 * Constitutional grounding by asset:
 *   §3.6: make learning visible (the page exists at all).
 *   §A10: the user sees what the System sees about them — same data
 *         the Coach prompt uses (loadCoachMemory) is rendered here.
 *         No shadow read.
 *   §A11: counts and questions, never verdicts. "You've heard about
 *         X three times" is a fact; the user decides if that's a
 *         pattern.
 *   §A7:  every datum surfaces with an offered next step. The
 *         "What you can do with this" footer per principle ties the
 *         observation to an action.
 *   §A18: section labels invite reflection, not rating. "What I've
 *         been noticing" not "Your performance score."
 */

type MemoryPattern = {
  principle: string;
  book?: string;
  citedCount: number;
  lastCitedAt: string;
};

type Snapshot = {
  totalAnalyses: number;
  patterns: MemoryPattern[];
  recentGradeMix: {
    productive: number;
    neutral: number;
    needsGuidance: number;
  };
  totalGraded: number;
};

export default function MyGrowthPage() {
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [loading, setLoading] = useState(true);
  // A failed read says what did not load and offers Try again (2026-12-24 sweep): it used to read only "Couldn't
  // load", with nothing to press but a reload. A signed-out read carries the shared sentence, so the line offers Sign in.
  const [failed, setFailed] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/me/coach-memory");
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        setFailed(isSignedOut(res.status, body) ? ` ${SIGNED_OUT}` : "");
        return;
      }
      const data = (await res.json()) as { snapshot: Snapshot };
      setSnap(data.snapshot);
      setFailed(null);
    } catch {
      setFailed("");
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="min-h-screen bg-base">
      <TopBar
        title="My growth"
        subtitle="What the System has been noticing about your communication · last 30 days"
      />

      <div className="p-4 md:p-6 max-w-3xl mx-auto space-y-5">
        {/* §A10 transparency preamble. The user needs to know: the
            data on this page is exactly what the Coach reads when
            forming its next response. No backstage read. */}
        <div className="glass-card p-4 border border-ember-400/30 bg-ember-400/5">
          <div className="flex items-start gap-2">
            <ShieldCheck
              className="w-4 h-4 text-brand shrink-0 mt-0.5"
              aria-hidden
            />
            <div>
              <p className="text-xs font-semibold text-primary">
                You see what the System sees about you.
              </p>
              <p className="text-[11px] text-secondary leading-relaxed mt-1">
                Everything on this page is the same data the Coach uses
                internally when reading your next draft. There&apos;s
                no separate read happening backstage. If a number here
                feels off, that&apos;s a signal — tell us, and we&apos;ll
                figure out together what the System is actually
                tracking.
              </p>
            </div>
          </div>
        </div>

        {loading && (
          <div className="flex items-center justify-center gap-2 text-xs text-muted py-10">
            <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden />
            Loading what we&apos;ve noticed…
          </div>
        )}
        {failed !== null && (
          <LoadFailedLine onRetry={() => load()} className="text-xs text-red-400">
            Couldn&apos;t load what the System has noticed about your messages.{failed}
          </LoadFailedLine>
        )}

        {snap && (
          <>
            {/* Sparse-data state — A11 silence when N is too small */}
            {snap.totalAnalyses < 3 && snap.totalGraded < 5 ? (
              <div className="glass-card p-6 text-center">
                <Hourglass
                  className="w-6 h-6 text-arc-300 mx-auto mb-3"
                  aria-hidden
                />
                <p className="text-sm text-primary font-medium mb-1">
                  We don&apos;t have enough yet.
                </p>
                <p className="text-xs text-secondary max-w-md mx-auto leading-relaxed">
                  The System needs at least a few drafts coached and a
                  handful of sent messages graded before we can show
                  you patterns. Right now we have{" "}
                  <span className="font-mono text-primary">
                    {snap.totalAnalyses}
                  </span>{" "}
                  Coach analyses and{" "}
                  <span className="font-mono text-primary">
                    {snap.totalGraded}
                  </span>{" "}
                  graded messages on the chain for you.
                </p>
                <p className="text-[11px] text-muted mt-3">
                  Per §A3 — sparse data should stay silent rather than
                  hallucinate patterns. The page populates as the
                  chain accumulates.
                </p>
              </div>
            ) : (
              <>
                {/* Recurring patterns — A11 mirror frame. The phrasing
                    is "I've noticed" not "you have a problem." */}
                <Section
                  icon={Sparkles}
                  title="What I&rsquo;ve been noticing"
                  subtitle="Principles the Coach has cited to you, in order of frequency. The count is a fact — whether it&rsquo;s a pattern worth pausing on is your call."
                >
                  {snap.patterns.length === 0 ? (
                    <p className="text-xs text-muted">
                      No recurring principles yet — every Coach citation
                      so far has been one-off. Either your patterns
                      are diverse (good signal) or the Coach hasn&apos;t
                      had enough to read (more drafts → more data).
                    </p>
                  ) : (
                    <ul className="space-y-3">
                      {snap.patterns.map((p) => {
                        const ago = daysAgo(p.lastCitedAt);
                        return (
                          <li
                            key={p.principle}
                            className="border-l-2 border-ember-400/40 pl-3"
                          >
                            <p className="text-sm font-semibold text-primary">
                              {p.principle}
                            </p>
                            {p.book && (
                              <p className="text-[11px] text-muted italic">
                                {p.book}
                              </p>
                            )}
                            <p className="text-xs text-secondary mt-1">
                              Cited{" "}
                              <span className="font-semibold text-brand">
                                {p.citedCount}×
                              </span>{" "}
                              · last surfaced{" "}
                              {ago === 0
                                ? "today"
                                : ago === 1
                                  ? "yesterday"
                                  : `${ago} days ago`}
                            </p>
                            {/* §A7 — every datum comes with an offered
                                next step. The phrasing is invitation,
                                not assignment. */}
                            <p className="text-[11px] text-secondary mt-1.5 italic">
                              Worth a look:{" "}
                              {p.citedCount >= 4
                                ? "this one&apos;s been recurring. Open the next conversation with a moment to notice if it lands the same way again."
                                : p.citedCount >= 2
                                  ? "showing up more than once. Pattern starting, or fair callbacks?"
                                  : "first observation — too early to call it anything."}
                            </p>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </Section>

                {/* Grade mix — communication baseline. The labels are
                    A18-shaped. "Productive" not "good"; "Needs
                    guidance" not "bad." */}
                {snap.totalGraded > 0 && (
                  <Section
                    icon={BookOpen}
                    title="How your messages have been landing"
                    subtitle="The Coach grades sent messages on whether the framing tends to produce clarity, neutrality, or pushback. This is downstream consequence — not a rating on you."
                  >
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <LearningHint
                        category="My growth · Coach grade"
                        title="Productive"
                        whatItIs="The percentage of your sent messages (last 30 days) graded as PRODUCTIVE by the Coach — meaning the framing tends to land cleanly, produce a clear next step, and reduce the number of clarification cycles needed."
                        why="Productive is the consequence measure for communication quality. Higher productive % usually correlates with shorter reply chains, fewer 'wait, what did you mean' loops, and the team's reasoning compounding faster. The Coach grades on language patterns, not your worth — this is downstream consequence per §A10."
                        how="If productive is climbing, your communication is sharpening — keep doing what you're doing. If it's flat or declining, check the Needs guidance count for the kinds of patterns the Coach is flagging. Use Guide my response BEFORE sending a high-stakes message to lift this rate further."
                        principle="Productive measures what your messages CAUSED downstream, not who you ARE. The grade is about pattern, not person."
                      >
                        <GradeStat
                          label="Productive"
                          count={snap.recentGradeMix.productive}
                          total={snap.totalGraded}
                          tone="emerald"
                        />
                      </LearningHint>
                      <LearningHint
                        category="My growth · Coach grade"
                        title="Neutral"
                        whatItIs="The percentage of your sent messages graded NEUTRAL — messages that neither sharpened the conversation nor introduced friction. Honest baseline rather than a verdict."
                        why="Most messages are neutral. The point of surfacing this percentage isn't to drive it down (sometimes neutral is exactly right — a simple acknowledgement, a status update, a quick yes). It's to PAIR with productive + needs-guidance so the picture is honest."
                        how="Watch it in context. A team where neutral is 70%+ might be under-engaging with the harder conversations; a team where it's 20% might be running hot. Neither is intrinsically wrong; both are signals to talk about."
                        principle="Neutral isn't bad. It's the baseline that makes productive and needs-guidance interpretable."
                      >
                        <GradeStat
                          label="Neutral"
                          count={snap.recentGradeMix.neutral}
                          total={snap.totalGraded}
                          tone="muted"
                        />
                      </LearningHint>
                      <LearningHint
                        category="My growth · Coach grade"
                        title="Needs guidance"
                        whatItIs="The percentage of your sent messages where the Coach flagged a risk pattern — usually NVC-evaluation, voss-bare-assertion, stone-identity-collision, or similar. The grade marks messages that COULD HAVE LANDED BETTER, not that you're at fault."
                        why="Risk patterns recur — once you ship a message with identity-collision language, you'll do it again unless someone surfaces it. Surfacing the rate is what makes the pattern improvable. Per §A18, this view is yours alone; admins see aggregate, never per-agent."
                        how="If the rate is climbing, click into the actual flagged messages in C.A.R.E or chats and read the Coach's note. The note explains WHICH pattern triggered and WHY the framing produced risk. Use that read in your NEXT draft. The point is compound improvement, not self-criticism."
                        principle="Patterns are improvable; people aren't 'fixed.' The discipline is in reading the pattern and changing the next draft."
                      >
                        <GradeStat
                          label="Needs guidance"
                          count={snap.recentGradeMix.needsGuidance}
                          total={snap.totalGraded}
                          tone="amber"
                        />
                      </LearningHint>
                    </div>
                    <p className="text-[11px] text-muted mt-3">
                      n = {snap.totalGraded} graded messages over the
                      last 30 days. The withheld grade (when the grader
                      was unavailable) is excluded — that&apos;s a
                      system-state, not a signal about you.
                    </p>
                  </Section>
                )}
              </>
            )}

            {/* Honesty caveat — surfaces the structural N threshold so
                the user knows the page deliberately stays quiet when
                evidence is thin. */}
            <div className="glass-card p-3 border border-gold-400/30 bg-gold-400/5 flex items-start gap-2">
              <TriangleAlert
                className="w-3.5 h-3.5 text-accent-text shrink-0 mt-0.5"
                aria-hidden
              />
              <p className="text-[11px] text-secondary leading-relaxed">
                The System refuses to surface patterns it doesn&apos;t
                have enough evidence for. If this page is sparse,
                that&apos;s the discipline working — not a feature
                gap. The §A3 anti-game default: small N stays silent.
              </p>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function Section({
  icon: Icon,
  title,
  subtitle,
  children,
}: {
  icon: React.ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="glass-card p-5">
      <div className="flex items-center gap-2 mb-1">
        <Icon className="w-4 h-4 text-brand" aria-hidden />
        <h2 className="text-sm font-semibold text-primary">{title}</h2>
      </div>
      {subtitle && (
        <p className="text-[11px] text-muted leading-relaxed mb-4">
          {subtitle}
        </p>
      )}
      {children}
    </div>
  );
}

function GradeStat({
  label,
  count,
  total,
  tone,
}: {
  label: string;
  count: number;
  total: number;
  tone: "emerald" | "muted" | "amber";
}) {
  const hasData = total > 0;
  const pct = hasData ? Math.round((count / total) * 100) : 0;
  const toneClass =
    tone === "emerald"
      ? "border-emerald-500/30 bg-emerald-500/5 text-emerald-300"
      : tone === "amber"
        ? "border-accent-text/30 bg-accent-text/5 text-accent-text"
        : "border-default bg-surface/40 text-secondary";
  return (
    <div className={`rounded-lg border p-3 ${toneClass}`}>
      <p className="text-[10px] uppercase tracking-widest font-bold">
        {label}
      </p>
      {/* hasData guard — when total is 0 the percentage is
          meaningless. Show an em-dash instead of '0%' so the user
          doesn't read a sparse-data state as a real grade of zero
          (caught in audit 2026-06-19). */}
      <p className="mt-1 text-lg font-bold text-primary">
        {hasData ? `${pct}%` : "—"}
      </p>
      <p className="text-[10px] text-muted font-mono">
        {hasData ? `${count} of ${total}` : "no data yet"}
      </p>
    </div>
  );
}

function daysAgo(iso: string): number {
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return 0;
  const diffMs = Date.now() - then;
  return Math.max(0, Math.floor(diffMs / (1000 * 60 * 60 * 24)));
}
