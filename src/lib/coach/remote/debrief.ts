/**
 * Meeting Debrief (Action Mode edits, 2026-12-15): after a call the rep writes how they think it went, in their own
 * words (a brain dump). Then the coach answers, from the transcript AND what the rep wrote.
 *
 * §3.3 is structural: the rep's read is recorded first and the coach's feedback is built on it, never written without
 * it. Both are append-only events on the call (§3.1). The feedback is checked here before it is shown: every quote it
 * cites must appear in the transcript, so a made-up line never reaches the rep. Pure.
 */
import { withoutDashes } from "@/lib/coach/remote/macroMode";
import { parseJsonReply } from "@/lib/llm/parseJsonReply";

export const DEBRIEF_WRITTEN = "coach.meeting_debrief_written";
export const DEBRIEF_FEEDBACK = "coach.meeting_debrief_feedback";

export const DEBRIEF_SYSTEM = `A sales rep just finished a call and wrote a debrief: how they think the meeting went, in their own words.
You are their coach. Read their debrief, then the transcript, and answer as JSON only.

Return exactly:
{"agree": [{"point": ..., "quote": ...}], "add": [{"point": ..., "quote": ...}], "next_time": ...}
- agree: 1 to 3 things the rep read correctly about the call, each confirmed by the transcript. Start with these.
- add: 0 to 3 things the transcript shows that the debrief missed or read differently. Kind, specific, never harsh.
- quote: words copied EXACTLY from the transcript that show the point, under 25 words, or null if no single line does.
- next_time: one concrete thing to try on the next call, in one or two sentences.
Speak to the rep as "you". Build on what they wrote; never ignore it. Use only what the transcript and the debrief say.
Friendly, to the point and confident. Never use dashes between words or clauses; use commas or a new sentence.`;

export type DebriefPoint = { point: string; quote: string | null };
export type DebriefFeedback = { agree: DebriefPoint[]; add: DebriefPoint[]; nextTime: string };

/** The message the coach reads: the rep's words first, then the call. */
export function debriefMessage(debrief: string, lines: Array<{ speaker: string; text: string }>, label: string | null): string {
  const who = (s: string) => (s === "agent" ? "Rep" : s === "customer" ? "Prospect" : "Speaker");
  return (
    `${label ? `Call: ${label}\n` : ""}THE REP'S DEBRIEF (they wrote this first, build on it):\n"${debrief}"\n\n` +
    `TRANSCRIPT:\n${lines.map((l) => `${who(l.speaker)}: ${l.text}`).join("\n")}\n\nYour feedback, JSON only.`
  );
}

const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/**
 * Parse and check the coach's answer. A quote not found in the transcript is dropped (the point stays, unquoted);
 * an answer with nothing to agree with and no next step is no answer (null → the route says so). Pure.
 */
export function parseDebriefFeedback(raw: string, transcript: string): DebriefFeedback | null {
  let j: unknown;
  try {
    j = parseJsonReply(raw);
  } catch {
    return null;
  }
  if (!j || typeof j !== "object") return null;
  const said = norm(transcript);
  const points = (v: unknown): DebriefPoint[] =>
    (Array.isArray(v) ? v : [])
      .slice(0, 3)
      .flatMap((x) => {
        if (!x || typeof x !== "object") return [];
        const p = (x as { point?: unknown }).point;
        const point = typeof p === "string" ? withoutDashes(p.trim()).slice(0, 400) : "";
        if (!point) return [];
        const q = (x as { quote?: unknown }).quote;
        const quote = typeof q === "string" && q.trim() && said.includes(norm(q)) ? q.trim().slice(0, 300) : null;
        return [{ point, quote }];
      });
  const o = j as { agree?: unknown; add?: unknown; next_time?: unknown };
  const agree = points(o.agree);
  const add = points(o.add);
  const nextTime = typeof o.next_time === "string" ? withoutDashes(o.next_time.trim()).slice(0, 500) : "";
  if (!agree.length && !add.length && !nextTime) return null;
  return { agree, add, nextTime };
}
