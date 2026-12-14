import "server-only";
import { dissectCoachV5 } from "@/lib/claude";
import { CONVERSATION_IS_DATA } from "@/lib/care/toolPrompts";
import { type SalesSession } from "@/lib/data/salesCoach";
import {
  DEFAULT_METHODOLOGY,
  sessionContextLines,
} from "@/lib/coach/v5/prepShared";
import { capCorpus } from "@/lib/llm/corpusBudget";
import { corpusForPrompt } from "@/lib/coach/v5/corpusForPrompt";

/**
 * Prep Time — the interactive "ask the coach" (Sessions build 2). BEFORE a
 * call, the rep asks a free-form question — advice, or "what am I selling?" —
 * and the coach answers, grounded in the company's PRODUCT details (0078) +
 * methodology corpus + the session context.
 *
 * §3.3 — the rep ASKED, so this is on-demand help; the coach advises, it does
 * not take over the call. §3.4 — NEVER fabricate product facts: if the answer
 * needs product details that aren't on file, it says so honestly rather than
 * inventing them. §A21 — reuses the corpus data layer + the control-exempt
 * Sales-Coach LLM path. Never throws; failure returns an honest failed state.
 */

export type PrepAnswer = {
  answer: string;
  hasAnswer: boolean;
  // F3-style (§3.4) — a real generation failure, distinct from an empty ask.
  failed: boolean;
};

// Exported for the corpus-cap wiring test (A30 gate) — a pure prompt builder, no side effects.
export function buildQASystemPrompt(
  corpus?: string | null,
  product?: string | null
): string {
  // Cap both to the shared corpus budget (INV22 / §3.4): a large custom corpus injected raw would starve the
  // reasoning model's output to empty (a dead Prep-Time Q&A).
  const methodology = corpus?.trim() ? capCorpus(corpus.trim()).content : DEFAULT_METHODOLOGY;
  const trimmedProduct = product?.trim();
  const productBlock = trimmedProduct
    ? `PRODUCT / OFFER DETAILS (what the rep sells — the ONLY source of product facts; never state a product specific that isn't here):\n${capCorpus(trimmedProduct).content}`
    : `PRODUCT / OFFER DETAILS: none on file. If the rep asks about what they're selling (price, features, terms), tell them honestly you don't have the product details and to ask an admin to add them in Settings → Coaching. Do NOT invent product facts.`;

  return `You are a sales coach helping a rep PREPARE before a call. They asked you
a question — answer it directly and practically. Ground technique/approach
answers in the METHODOLOGY; ground "what am I selling" answers in the PRODUCT
DETAILS.

METHODOLOGY:
${methodology}

${productBlock}

RULES:
- Be concise — a few sentences, not an essay. The rep is about to go.
- §3.3 — you advise + prepare; you do NOT script them or take over the call.
- §3.4 — never fabricate. If you don't have what they need, say so plainly.

Respond with plain text (no JSON) — just your answer.`;
}

function sessionContext(s: SalesSession): string {
  return sessionContextLines(s).join("\n");
}

export async function answerPrepQuestion(args: {
  companyId: string;
  session: SalesSession;
  question: string;
}): Promise<PrepAnswer> {
  try {
    const [corpus, product] = await Promise.all([
      corpusForPrompt("lib/coach/v5/salesPrepQA", args.companyId),
      corpusForPrompt("lib/coach/v5/salesPrepQA", args.companyId, "product"),
    ]);
    // Fence the rep's free-form question + session context as data (consistency with every sibling coach engine
    // — salesIntel/salesScore/ask-coach; audit 2026-08-19). LOW today (the only injectable text is the rep's own
    // question, pre-call, no customer transcript), but it means a future edit that feeds external text inherits it.
    const systemPrompt = buildQASystemPrompt(corpus?.content, product?.content) + CONVERSATION_IS_DATA;
    const userMessage = `The rep is preparing for this call:
${sessionContext(args.session)}

Their question: "${args.question}"

Answer concisely.`;

    const r = await dissectCoachV5({
      engine: "sales_prep_qa",
      companyId: args.companyId,
      systemPrompt,
      userMessage,
    });
    // Suppression (control gate) — Sales Coach is exempt, so an edge case;
    // treat as an honest non-answer, not a failure.
    if (r.suppressed) return { answer: "", hasAnswer: false, failed: false };
    const answer = (r.text ?? "").trim();
    // An empty model response IS a failure (§3.4 — say "try again", not blank).
    if (!answer) return { answer: "", hasAnswer: false, failed: true };
    return { answer, hasAnswer: true, failed: false };
  } catch {
    return { answer: "", hasAnswer: false, failed: true };
  }
}
