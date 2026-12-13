import { TALK_IDEAL_REP_SHARE } from "@/lib/coach/v5/skillAnalytics";

/**
 * Role-play interaction stats (gap C-ENAB-17; Gong's practice "How am I doing? Interaction stats: talk ratio, question
 * rate"). Counted exactly from the practice's own messages — no AI, nothing stored (a role-play is practice; the route
 * keeps nothing). A text role-play has no clock, so the stats are shares and counts, never "per hour".
 *
 * The talk share is judged against the same ideal the real-call Talk/Listen skill uses (TALK_IDEAL_REP_SHARE, 50%), so
 * practice and real calls speak one language. Balanced = within BALANCE_BAND points of it.
 */
export const BALANCE_BAND = 10;
/** A rep turn this long (in words) is a monologue in a conversation that should be a back-and-forth. */
export const MONOLOGUE_WORDS = 80;
/** Asking in at least this share of your turns keeps it a conversation (the real-call Questions skill reads the same share). */
export const GOOD_QUESTION_SHARE = 0.4;

export type InteractionStats = {
  repTurns: number;
  repWords: number;
  prospectWords: number;
  /** The rep's share of all words, 0–100; null with no words at all. */
  repSharePct: number | null;
  talk: "balanced" | "talked_more" | "listened_more" | null;
  /** Questions the rep asked (sentences ending in "?"). */
  questions: number;
  /** Share of rep turns that asked at least one question, 0–1; null with no rep turns. */
  questionTurnShare: number | null;
  longestTurnWords: number;
  monologue: boolean;
};

const words = (t: string) => t.split(/\s+/).filter(Boolean).length;

export function interactionStats(messages: ReadonlyArray<{ role: "rep" | "prospect"; text: string }>): InteractionStats {
  const rep = messages.filter((m) => m.role === "rep");
  const repWords = rep.reduce((n, m) => n + words(m.text), 0);
  const prospectWords = messages.filter((m) => m.role === "prospect").reduce((n, m) => n + words(m.text), 0);
  const all = repWords + prospectWords;
  const repSharePct = all === 0 ? null : Math.round((repWords / all) * 100);
  const talk =
    repSharePct === null ? null
      : Math.abs(repSharePct - TALK_IDEAL_REP_SHARE) <= BALANCE_BAND ? "balanced"
        : repSharePct > TALK_IDEAL_REP_SHARE ? "talked_more" : "listened_more";
  // A question is a sentence that ends in "?" — "Is it the price? Or the timing?" is two.
  const questionsIn = (t: string) => (t.match(/\?+/g) ?? []).length;
  const questions = rep.reduce((n, m) => n + questionsIn(m.text), 0);
  const asking = rep.filter((m) => questionsIn(m.text) > 0).length;
  const longestTurnWords = rep.reduce((n, m) => Math.max(n, words(m.text)), 0);
  return {
    repTurns: rep.length,
    repWords,
    prospectWords,
    repSharePct,
    talk,
    questions,
    questionTurnShare: rep.length === 0 ? null : asking / rep.length,
    longestTurnWords,
    monologue: longestTurnWords >= MONOLOGUE_WORDS,
  };
}
