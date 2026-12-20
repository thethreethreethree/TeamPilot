import { isQuestion, stretches, validateSegments, type Segment } from "./stats";

/**
 * Who led the conversation (Gong gap C-CI-110 "AI identifies who is in charge of the conversation"). Read from three
 * things anyone can check on the transcript — never from what was meant:
 *   · questions: who asked more of them (the same question rule as the rep's question rate, stats.isQuestion);
 *   · talk: who spoke more of the time;
 *   · longest turn: who held the floor longest without the other speaking.
 * A side that wins at least two of the three led; otherwise the lead was shared. A tie on a signal counts for nobody.
 * Too little to judge (fewer than MIN_LINES lines by known speakers, or one side never spoke) is null, never a guess.
 * Pure.
 */
export const MIN_LINES = 6;
export type Side = "rep" | "customer";
export type Lead = {
  lead: Side | "shared";
  repQuestions: number;
  customerQuestions: number;
  repShare: number;
  repLongestMs: number;
  customerLongestMs: number;
};

export function conversationLead(input: Segment[]): Lead | null {
  const segs = validateSegments(input).filter((s) => s.speaker !== "unknown");
  if (segs.length < MIN_LINES) return null;
  const ms = { rep: 0, customer: 0 };
  const q = { rep: 0, customer: 0 };
  for (const s of segs) {
    const side = s.speaker as Side;
    ms[side] += Math.max(0, s.endMs - s.startMs);
    if (isQuestion(s.text)) q[side] += 1;
  }
  if (ms.rep === 0 || ms.customer === 0) return null;
  const st = stretches(segs);
  const longest = (side: Side) => Math.max(0, ...st.filter((x) => x.speaker === side).map((x) => x.ms));
  const repLongestMs = longest("rep"), customerLongestMs = longest("customer");
  const repShare = ms.rep / (ms.rep + ms.customer);
  const wins = { rep: 0, customer: 0 };
  const score = (a: number, b: number) => {
    if (a > b) wins.rep += 1;
    else if (b > a) wins.customer += 1;
  };
  score(q.rep, q.customer);
  score(ms.rep, ms.customer);
  score(repLongestMs, customerLongestMs);
  const lead: Lead["lead"] = wins.rep >= 2 ? "rep" : wins.customer >= 2 ? "customer" : "shared";
  return { lead, repQuestions: q.rep, customerQuestions: q.customer, repShare, repLongestMs, customerLongestMs };
}

/** Rounded to whole seconds once, then split: rounding only the leftover gave "1 min 60 s" and "60 s" (supervisor 2026-12-21). */
const secs = (ms: number) => {
  const t = Math.max(0, Math.round(ms / 1000));
  return t >= 60 ? `${Math.floor(t / 60)} min ${t % 60} s` : `${t} s`;
};

/** The line shown on the call. */
export function leadWords(l: Lead): string {
  const who = l.lead === "rep" ? "The rep led this conversation" : l.lead === "customer" ? "The customer led this conversation" : "The lead was shared";
  const total = l.repQuestions + l.customerQuestions;
  const qs = total ? `the rep asked ${l.repQuestions} of ${total} questions` : "no questions were asked";
  return `${who}: ${qs}, the rep spoke ${Math.round(l.repShare * 100)}% of the time, and the longest turn was the ${l.repLongestMs >= l.customerLongestMs ? "rep's" : "customer's"} (${secs(Math.max(l.repLongestMs, l.customerLongestMs))}).`;
}
