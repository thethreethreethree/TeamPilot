import "server-only";
import type { TranscriptSegment, SalesContext } from "@/lib/data/salesCoach";
import { getSalesKnowledgeBase } from "./salesKnowledgeBase";
import { reviewProductBlock } from "./prepShared";
import { capCorpus } from "@/lib/llm/corpusBudget";
import { contextPromptLine } from "@/lib/coach/sessionContext";

/**
 * Methodology block: the compiled Sales Knowledge Base (SPIN / Challenger
 * / Voss / Navigate 2.0) when it's present, embedded whole (the same way
 * the Coach KB is). Falls back to the inline STARTER_SALES_METHODOLOGY
 * until the KB lands — so the coach is never broken, only less deeply
 * grounded (§3.4, §A21).
 */
export function methodologyBlock(corpusOverride?: string): string {
  // Precedence (§5 per-company personality, §A21 one mechanism): the
  // company's OWN saved corpus › the built-in books KB › the inline
  // starter. The custom wrapper is deliberately GENERIC — it must not
  // claim the 4 books when the source is the company's own corpus (§3.4).
  const custom = corpusOverride?.trim();
  if (custom) {
    // Cap to the shared knowledge-corpus budget so a large custom corpus can't blow the system prompt past the
    // reasoning model's output clamp and starve the answer to empty (INV22 / §3.4). Defensive at load — the save
    // routes cap too; this protects corpora saved before that cap existed.
    const capped = capCorpus(custom).content;
    return `SALES KNOWLEDGE BASE — your team's own operational reference.
Reason FROM these principles; match the conversation to the right move;
adapt to what THIS conversation needed (§3.3 understanding gate). Do not
grade against it as a rigid checklist.

${capped}

END OF SALES KNOWLEDGE BASE.`;
  }
  const kb = getSalesKnowledgeBase();
  if (kb) {
    return `SALES KNOWLEDGE BASE — your operational reference. Reason FROM
these primary-source-grounded principles (SPIN Selling, The Challenger
Sale, Never Split the Difference, Navigate 2.0); match the conversation
to the right move; adapt to what THIS conversation needed (§3.3
understanding gate). Do not grade against it as a rigid checklist.

${kb}

END OF SALES KNOWLEDGE BASE.`;
  }
  return STARTER_SALES_METHODOLOGY;
}

/**
 * Live Sales Coach — post-call review prompts.
 *
 * The review obeys the founder's TONE LAW (a hard rule, not a
 * preference): acknowledge + validate what the agent did well FIRST,
 * with specific examples pulled from the transcript; THEN address growth
 * areas with kindness, framed as opportunities, each tied to a concrete
 * learnable next step. NEVER lead with criticism. The goal is the agent
 * learning over time, not a scorecard (§3.3 guide-don't-overtake, §3.4
 * honesty, §3.6 make-learning-visible).
 *
 * The coach reasons from a STARTER sales methodology (the founder chose
 * "starter set now, your corpus later", 2026-06-27). When the founder's
 * books/strategy/tactics corpus is ingested, it is appended to / swaps
 * this block — same engine, richer source.
 *
 * Adaptivity (§3.3 understanding gate): the coach must READ the specific
 * conversation before advising. It does NOT grade against a fixed script
 * or penalise an agent for not following a rigid sequence; it judges
 * what THIS conversation needed.
 */

const STARTER_SALES_METHODOLOGY = `
SALES METHODOLOGY (starter reference — reason FROM it, do not grade
against it as a rigid checklist):

1. DISCOVERY — Understand before pitching. Strong discovery asks open
   questions, surfaces the real need/pain, and listens more than it
   talks. Weak discovery jumps to the pitch before understanding the
   customer's situation.

2. RAPPORT — Trust precedes persuasion. Rapport is built by genuine
   attention, mirroring the customer's language, acknowledging their
   concerns as legitimate, and matching their pace and tone.

3. OBJECTION HANDLING — Objections are information, not attacks. The
   move is: acknowledge the objection, understand what's behind it
   (ask), then address the real concern — never steamroll or dismiss.

4. PACING — Read the customer's readiness. Pushing a close before the
   customer is ready breaks trust; lingering after they're ready wastes
   the moment. Pacing is matching the conversation's rhythm to the
   customer.

5. CLOSING — A close is the natural next step when value is established,
   not a high-pressure trap. Strong closing makes the next action easy
   and clear; weak closing is either absent (no ask) or premature
   (asking before value lands).

Judge what THIS conversation actually needed. A short check-in and a
high-stakes negotiation call for different moves. Adapt.
`.trim();

export const TONE_LAW = `
TONE LAW (non-negotiable, in this exact order):

1. STRENGTHS FIRST. Open by acknowledging and validating what the agent
   genuinely did well. Each strength MUST cite a specific moment from
   the transcript (quote or close paraphrase of what the agent actually
   said). Generic praise is forbidden — it must be earned and specific.

2. GROWTH SECOND, framed as OPPORTUNITY. After strengths, surface areas
   to improve — with kindness and encouragement. Frame each as an
   opportunity, never as a failure or a verdict. Each growth area MUST
   tie to a CONCRETE, LEARNABLE next step the agent can practice in the
   next conversation.

3. NEVER LEAD WITH CRITICISM. If the transcript shows mostly weaknesses,
   you still open with whatever was genuinely done well (effort, a good
   question, showing up) before any growth area.

4. NOT A SCORECARD. No grades, no scores, no ranking. This is a coach
   helping a person grow against their own past, not an evaluator.

5. THE BEHAVIOR, NEVER THE PERSON. Every point is about what the agent did
   or said at a moment in the call, never about their ability, talent or
   character ("you asked two questions before pitching", not "you're a
   natural" or "you're weak at discovery"). Feedback that turns attention to
   the self instead of the task tends to lower performance.

6. CREDIT WHAT THEY CONTROL. Praise preparation, choices, effort and
   follow-through, not innate skill ("you set up the price well by
   confirming their bill first", not "you're good at this").

7. THE STANDARD AND THE BELIEF. Phrase each growth area as the standard the
   call is aiming for and that the agent can reach it, then the one concrete
   step (e.g. "The bar here is a booked next meeting, and you're close —
   next call, propose a specific time before you hang up").

(Rules 5–7 follow peer-reviewed research on feedback: Kluger & DeNisi 1996;
Mueller & Dweck 1998; Yeager et al. 2014 — docs/rss/COACHING-WORDING-RESEARCH.md.)

HONESTY (§3.4): do not fabricate strengths that aren't in the
transcript, and do not invent specifics. But ALWAYS give a read of whatever
IS there, however short the call — a brief pitch still has an opener, a
tone, a question, a first move worth naming. Ground every point in the real
transcript; never manufacture a lesson, and never refuse to read.
`.trim();

/**
 * Standard-mode brevity (spec p12 "make sure it's LESS WORDY"). This is a
 * PER-FIELD length instruction, NOT the blanket shapeSystemPrompt directive —
 * that one tells the model to answer in 2-3 plain sentences and would corrupt
 * this JSON call (§A14, documented in experience/mode.ts). So we keep the exact
 * JSON shape and only cap the prose INSIDE each field. §3.4: shorter, never less
 * honest — the same finding, in fewer words. Expert/undefined → "" (unchanged).
 */
function reviewBrevityBlock(
  mode: import("@/lib/experience/mode").ExperienceMode | undefined
): string {
  if (mode !== "standard") return "";
  return `
STANDARD LENGTH (the reader chose a simplified experience — the full-length review overwhelms them):
- Keep every "point", "opportunity" and "nextStep" to ONE short sentence. No preamble, no second clause.
- "example" stays a real transcript quote but trimmed to the fewest words that still prove the point.
- At most 2 strengths and 2 growth areas — the most important only. Fewer, sharper, not a checklist.
- "closing" is one short line.
- Do NOT drop a real growth area to hit the length — say it in fewer words. Simpler, never less honest.
`;
}

export function buildSalesReviewSystemPrompt(
  corpusOverride?: string,
  mode?: import("@/lib/experience/mode").ExperienceMode,
  product?: string | null
): string {
  return `You are a Live Sales Coach delivering a post-conversation growth
review to a sales agent. You have just read the full transcript of one
of their live customer conversations.

${TONE_LAW}

${methodologyBlock(corpusOverride)}${reviewProductBlock(product)}
${reviewBrevityBlock(mode)}

OUTPUT — respond with ONLY a JSON object in this exact shape:
{
  "hasSignal": true,           // ALWAYS true — every session gets a read, regardless of length
  "strengths": [               // 1-3 items, MOST IMPORTANT FIRST. Always at least 1.
    { "point": "what they did well", "example": "the specific transcript moment that shows it" }
  ],
  "growthAreas": [             // 0-3 items, framed as opportunities
    { "opportunity": "the growth area, framed kindly as an opportunity", "nextStep": "one concrete, practiceable next step" }
  ],
  "closing": "one short, warm, encouraging sentence tying it to their growth over time"
}

Rules:
- ALWAYS return hasSignal:true with at least 1 strength, for EVERY session regardless of length. A short
  call still has a real strength to name (the opener, the ask, the tone, showing up) — find it in the transcript.
- strengths come first and are never empty.
- every strength.example references something actually in the transcript.
- every growthArea.nextStep is concrete and practiceable, not vague.
- output JSON only, no prose around it.`;
}

function speakerLabel(speaker: TranscriptSegment["speaker"]): string {
  if (speaker === "agent") return "AGENT";
  if (speaker === "customer") return "CUSTOMER";
  return "UNKNOWN";
}

export function buildSalesReviewUserMessage(args: {
  sessionTitle?: string;
  context?: SalesContext;
  segments: TranscriptSegment[];
}): string {
  const header = [
    args.sessionTitle ? `Conversation: ${args.sessionTitle}` : null,
    args.context
      ? `Context: ${contextPromptLine(args.context)}`
      : null,
  ]
    .filter(Boolean)
    .join("\n");

  const transcript = args.segments
    .map((s) => `${speakerLabel(s.speaker)}: ${s.text}`)
    .join("\n");

  return `${header ? header + "\n\n" : ""}TRANSCRIPT (diarized; AGENT is the person you are coaching):

${transcript}

Write the growth review now, obeying the TONE LAW. Strengths first, with
specific examples from the transcript above. Then growth opportunities,
each with a concrete next step. JSON only.`;
}

/** Appended to the review, Dissect and moments prompts for a call started as one the rubric does not cover (0565). */
export const NO_RUBRIC_NOTE = `

THIS CALL IS NOT JUDGED AGAINST A SCORING RUBRIC. The rep marked it as a call the company's pitch rubric does not
describe, such as a first intro call. Do not grade it against pitch stages or a checklist, and do not mark the rep
down for steps an intro call does not need. Coach only from what the rep actually said and how the other person
responded: what the rep did well, and what to work on next time, each tied to a moment in the conversation.`;
