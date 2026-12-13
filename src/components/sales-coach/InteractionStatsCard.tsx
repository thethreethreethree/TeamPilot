"use client";

import { interactionStats, BALANCE_BAND, GOOD_QUESTION_SHARE, MONOLOGUE_WORDS } from "@/lib/coach/practice/interactionStats";
import { TALK_IDEAL_REP_SHARE } from "@/lib/coach/v5/skillAnalytics";

/**
 * "How you did" on a role-play's review (gap C-ENAB-17; Gong's practice interaction stats). Counted from the practice's
 * own messages (interactionStats) — exact, no AI. Green where the habit was right; amber with one line of what to try.
 */
export function InteractionStatsCard({ messages }: { messages: ReadonlyArray<{ role: "rep" | "prospect"; text: string }> }) {
  const s = interactionStats(messages);
  if (s.repTurns === 0) return null;
  const good = "text-emerald-700 dark:text-emerald-400";
  const warn = "text-amber-700 dark:text-amber-400";
  const asked = s.questionTurnShare !== null && s.questionTurnShare >= GOOD_QUESTION_SHARE;
  return (
    <section aria-label="How you did" className="rounded-2xl border border-default bg-surface p-4 space-y-3">
      <p className="text-[10px] uppercase tracking-widest text-muted">How you did</p>
      <div className="grid grid-cols-3 gap-2 text-center">
        <div className="rounded-lg border border-default px-2 py-2">
          <p className={`text-lg font-semibold tabular-nums ${s.talk === "balanced" ? good : warn}`}>{s.repSharePct}%</p>
          <p className="text-[10px] text-muted">of the words were yours</p>
        </div>
        <div className="rounded-lg border border-default px-2 py-2">
          <p className={`text-lg font-semibold tabular-nums ${asked ? good : warn}`}>{s.questions}</p>
          <p className="text-[10px] text-muted">{s.questions === 1 ? "question" : "questions"} asked</p>
        </div>
        <div className="rounded-lg border border-default px-2 py-2">
          <p className={`text-lg font-semibold tabular-nums ${s.monologue ? warn : good}`}>{s.longestTurnWords}</p>
          <p className="text-[10px] text-muted">words in your longest turn</p>
        </div>
      </div>
      <ul className="space-y-1 text-xs text-secondary">
        {s.talk === "talked_more" && <li>You did most of the talking. Aim near {TALK_IDEAL_REP_SHARE}% (within {BALANCE_BAND}): ask, then let them answer.</li>}
        {s.talk === "listened_more" && <li>They did most of the talking. Good listening — make sure you also land your point.</li>}
        {s.talk === "balanced" && <li className={good}>A balanced conversation.</li>}
        {!asked && <li>Ask in more of your turns — about {Math.round(GOOD_QUESTION_SHARE * 100)}% or more keeps it a conversation.</li>}
        {s.monologue && <li>One turn ran {s.longestTurnWords} words. Break anything over {MONOLOGUE_WORDS} with a question.</li>}
      </ul>
    </section>
  );
}
