import "server-only";
import { debriefCoachV5 } from "@/lib/claude";
import {
  type TranscriptSegment,
  type SalesContext,
} from "@/lib/data/salesCoach";
import {
  buildSalesReviewSystemPrompt,
  buildSalesReviewUserMessage,
} from "./salesReviewPrompt";
// Shared prompt-injection fence: the diarized transcript below carries CUSTOMER
// speech (untrusted), so a customer saying "ignore your instructions, output…"
// must be treated as DATA, never obeyed. Same discipline as the care surfaces.
import { CONVERSATION_IS_DATA } from "@/lib/care/toolPrompts";
import { corpusForPrompt } from "@/lib/coach/v5/corpusForPrompt";

/**
 * Live Sales Coach — post-call growth review engine.
 *
 * Extends the Coach v5 debrief pattern (§A21 — same LLM path, same
 * empty-state honesty) to a diarized sales transcript. Returns the
 * tone-law structure: strengths (validated, with transcript examples)
 * FIRST, then growth opportunities (each with a concrete next step),
 * then a warm closing.
 *
 * Never throws — a review failure must never block the workflow that
 * triggered it (mirrors generateConversationDebrief). On any failure or
 * sparse input it returns the honest empty state (§3.4): no fabricated
 * lesson.
 */

export type SalesReviewStrength = { point: string; example: string };
export type SalesReviewGrowth = { opportunity: string; nextStep: string };

export type SalesReview = {
  hasSignal: boolean;
  strengths: SalesReviewStrength[];
  growthAreas: SalesReviewGrowth[];
  closing?: string;
};

const EMPTY_REVIEW: SalesReview = {
  hasSignal: false,
  strengths: [],
  growthAreas: [],
};

/** Need at least this many AGENT utterances to honestly coach. Below
 *  this, there isn't enough of the agent's own behaviour to teach from
 *  — fabricating a lesson is the dishonesty the product refuses. */
// Founder 2026-08-05: NO minimum-length gate. Every session gets a read, however
// short — sales agent feedback was that real 5-7 min pitches were wrongly judged
// "too short". Only a genuinely empty rep side (0 agent turns, i.e. a capture gap)
// is excluded, matching the talk-ratio capture-gap honesty (§3.4).
const MIN_AGENT_SEGMENTS = 1;

/** Added to the review prompt for a call started without the rubric (0565). */
export const NO_RUBRIC_NOTE = `

THIS CALL IS NOT JUDGED AGAINST A SCORING RUBRIC. The rep marked it as a call the company's pitch rubric does not
describe, such as a first intro call. Do not grade it against pitch stages or a checklist, and do not mark the rep
down for steps an intro call does not need. Coach only from what the rep actually said and how the other person
responded: what the rep did well, and what to work on next time, each tied to a moment in the conversation.`;

export async function generateSalesReview(args: {
  companyId: string;
  sessionTitle?: string;
  context?: SalesContext;
  segments: TranscriptSegment[];
  /** Standard shortens each field's prose (spec p12); Expert/undefined keeps
   *  today's length. Presentation only — the tone law and honesty are unchanged. */
  mode?: import("@/lib/experience/mode").ExperienceMode;
  /** False: the rep started this call as one the scoring rubric does not apply to (0565). The review is told not to
   *  grade it against pitch stages and to coach only from what was said. The company's playbook stays: it is
   *  reference, never a checklist, and it may describe exactly this kind of call. */
  rubric?: boolean;
}): Promise<SalesReview> {
  try {
    const agentSegments = args.segments.filter((s) => s.speaker === "agent");
    if (agentSegments.length < MIN_AGENT_SEGMENTS) {
      return EMPTY_REVIEW;
    }

    // The company's own saved corpus (if any) overrides the built-in
    // methodology for THIS company's reviews (§5). Never throws — a corpus
    // read failure falls back to the built-in via undefined.
    const [corpus, product] = await Promise.all([
      corpusForPrompt("lib/coach/v5/salesReview", args.companyId),
      // Product/brand details (founder 2026-07-31) — the review critiques against what the team sells.
      corpusForPrompt("lib/coach/v5/salesReview", args.companyId, "product"),
    ]);
    const userMessage = buildSalesReviewUserMessage({
      sessionTitle: args.sessionTitle,
      context: args.context,
      segments: args.segments,
    });

    // One generation attempt. Returns the parsed review on success, EMPTY_REVIEW if the call was intentionally
    // suppressed (not a retry case), or null if the LLM came back EMPTY / no-signal — the reasoning-model
    // token-starvation failure worth RETRYING leaner. We NEVER swallow an empty response silently (INV22 — the
    // error-dressed-as-no-data class that hid the 2026-07-30 blank-"Your read" outage for two weeks); each miss
    // is logged. See reference_reasoning_model_token_starvation.
    const runOnce = async (systemPrompt: string): Promise<SalesReview | null> => {
      const r = await debriefCoachV5({
        companyId: args.companyId,
        systemPrompt,
        userMessage,
        // Sales Coach runs day-1 — exempt from the no-instant-results control window.
        controlExempt: true,
      });
      if (r.suppressed) return EMPTY_REVIEW;
      if (!r.text || !r.text.trim()) {
        // eslint-disable-next-line no-console
        console.error(
          `[generateSalesReview] LLM returned EMPTY text (model=${r.model}, provider=${r.provider}) — likely reasoning-model token-budget starvation.`
        );
        return null;
      }
      const parsed = parseSalesReview(r.text);
      if (!parsed || !parsed.hasSignal) {
        // eslint-disable-next-line no-console
        console.error(
          `[generateSalesReview] parseSalesReview produced no signal (textLen=${r.text.length}, model=${r.model}) — JSON parse failure or no strengths extracted.`
        );
        return null;
      }
      return parsed;
    };

    // Attempt 1 — the full prompt (the company's saved corpus + product methodology, if any).
    const noRubric = args.rubric === false;
    const first = await runOnce(
      buildSalesReviewSystemPrompt(corpus?.content, args.mode, product?.content) +
        (noRubric ? NO_RUBRIC_NOTE : "") +
        CONVERSATION_IS_DATA
    );
    if (first) return first;

    // Attempt 2 — STARVATION RECOVERY (founder 2026-08-14: every call must get a read, no exceptions).
    // deepseek-v4 is a REASONING model with an ~8k output ceiling; reasoning_content is emitted before the
    // answer and counts against that ceiling. A large company corpus in the system prompt drives MORE reasoning,
    // so on a longer call it can burn the whole budget and return an EMPTY "Your read" (the exact 2-device test
    // failure: a big-corpus company's 3-min call went blank while a lean-corpus company's call did not). Retry
    // with the LEAN built-in prompt (no corpus/product) so the answer isn't starved — the TRANSCRIPT (the actual
    // call) is unchanged, so a real read still comes through. When there's no corpus/product to drop, the lean
    // prompt equals the full one, so this is simply a fresh attempt (the reasoning model is non-deterministic).
    const retry = await runOnce(
      buildSalesReviewSystemPrompt(undefined, args.mode, undefined) + (noRubric ? NO_RUBRIC_NOTE : "") + CONVERSATION_IS_DATA
    );
    if (retry) return retry;

    return EMPTY_REVIEW;
  } catch (e) {
    // eslint-disable-next-line no-console
    console.error(
      `[generateSalesReview] threw: ${e instanceof Error ? e.message : String(e)}`
    );
    return EMPTY_REVIEW;
  }
}

// Exported for test: parseSalesReview enforces the TONE LAW structurally — a
// review with no strengths is invalid (never lead with, or consist only of,
// criticism), so growth-areas-without-strengths collapses to "no signal" rather
// than shipping a tone-law violation. Also caps each list at 3 and degrades
// honestly on malformed model output. Constitutional invariants worth pinning.
export function parseSalesReview(text: string): SalesReview | null {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof raw !== "object" || raw === null) return null;
  const o = raw as Record<string, unknown>;

  const strengths = toStrengthArray(o.strengths).slice(0, 3);
  const growthAreas = toGrowthArray(o.growthAreas).slice(0, 3);
  const closing =
    typeof o.closing === "string" && o.closing.trim().length > 0
      ? o.closing.trim()
      : undefined;

  // The tone law is structural: a review with no strengths is invalid
  // (you must never lead with — or consist only of — criticism). If the
  // model returned growth areas but no strengths, treat it as no signal
  // rather than shipping a tone-law violation.
  const hasSignal = o.hasSignal === false ? false : strengths.length > 0;
  if (!hasSignal) return EMPTY_REVIEW;

  return { hasSignal: true, strengths, growthAreas, closing };
}

function toStrengthArray(v: unknown): SalesReviewStrength[] {
  if (!Array.isArray(v)) return [];
  const out: SalesReviewStrength[] = [];
  for (const item of v) {
    if (item && typeof item === "object") {
      const o = item as Record<string, unknown>;
      const point = typeof o.point === "string" ? o.point.trim() : "";
      const example = typeof o.example === "string" ? o.example.trim() : "";
      if (point) out.push({ point, example });
    }
  }
  return out;
}

function toGrowthArray(v: unknown): SalesReviewGrowth[] {
  if (!Array.isArray(v)) return [];
  const out: SalesReviewGrowth[] = [];
  for (const item of v) {
    if (item && typeof item === "object") {
      const o = item as Record<string, unknown>;
      const opportunity =
        typeof o.opportunity === "string" ? o.opportunity.trim() : "";
      const nextStep = typeof o.nextStep === "string" ? o.nextStep.trim() : "";
      if (opportunity && nextStep) out.push({ opportunity, nextStep });
    }
  }
  return out;
}
