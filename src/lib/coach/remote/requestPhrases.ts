/**
 * Possible feature requests (Gong gap C-CS-06: "product feedback and feature requests from conversations"). A rep flags a
 * customer's ask on a call (0488, C-CI-81); before this, a request was found only if someone thought to flag it. This
 * finds customer lines that read like an ask and offers them to a person to flag. It never files anything itself: the
 * person reads the line, writes what was asked for, and files it (§3.3 — the System surfaces, the person decides).
 *
 * The vocabulary is authored ONCE, by category (A13), not a word per miss. Each category is a set of whole phrasings a
 * customer uses to ask for something a product does not do, or may not do:
 *   · wish        "I wish it…", "it would be great if…", "I'd love it if…"
 *   · capability  "does it integrate with…", "is there a way to…", "do you support…"
 *   · roadmap     "any plans to…", "on your roadmap", "do you plan to add…"
 *   · need        "we need it to…", "what's missing is…"
 * A line is matched only when the CUSTOMER said it. Pure and deterministic, so a miss is a calibration question about a
 * category ("which phrasing is absent"), never a judgment call.
 */
export type RequestCategory = "wish" | "capability" | "roadmap" | "need";

export const REQUEST_CATEGORY_LABEL: Record<RequestCategory, string> = {
  wish: "A wish",
  capability: "Asked if it can",
  roadmap: "Asked about plans",
  need: "Said they need",
};

const PRODUCT = "(?:it|this|that|the (?:app|product|system|tool|platform|software)|your (?:app|product|system|tool|platform|software))";
const VERB = "(?:do|support|integrate|connect|sync|export|import|handle|work with|track|show|send|let)";

export const REQUEST_PATTERNS: Record<RequestCategory, RegExp[]> = {
  wish: [
    /\bi wish (?:it|there|we|your|the)\b/i,
    /\bi wish you (?:had|could|would|guys had)\b/i,
    /\bi'?d love (?:it )?if\b/i,
    /\bit (?:would|'d) be (?:great|nice|helpful|awesome|amazing|really useful|useful) (?:if|to have)\b/i,
  ],
  capability: [
    new RegExp(`\\b(?:does|can|could|will) ${PRODUCT} (?:also )?${VERB}\\b`, "i"),
    /\bis there (?:a|any) way to\b/i,
    /\bdo you (?:guys )?(?:support|integrate with|connect to|have an? (?:integration|api|app|feature|option|setting))\b/i,
  ],
  roadmap: [
    /\b(?:any|are there) plans to\b/i,
    /\bon (?:your|the) roadmap\b/i,
    /\bdo you (?:plan|intend) (?:to|on) (?:add|support|build|offer)/i,
  ],
  need: [
    /\bwe (?:really )?need (?:it|something|a way|the (?:app|system|tool)) to\b/i,
    /\b(?:the )?(?:one )?thing (?:that'?s|it'?s|that is) missing\b/i,
    /\bwhat'?s missing (?:is|for us)\b/i,
  ],
};

/**
 * A loose first pass for the database, so only lines that could match are read: plain words in a POSIX alternation,
 * which reads the same in Postgres and here. Every line it lets through is judged by `requestCategory`.
 */
export const REQUEST_PREFILTER = "wish|love it if|love if|would be|'d be|is there a|do you|any plans|are there plans|roadmap|plan to|plan on|does it|can it|could it|will it|does the|can the|does your|can your|does this|can this|need it|need something|need a way|missing";

/** The first category a customer line reads as, or null. Lines under 12 characters are never matched. */
export function requestCategory(text: string | null | undefined): RequestCategory | null {
  const t = (text ?? "").replace(/\s+/g, " ").replace(/[‘’]/g, "'").trim();
  if (t.length < 12) return null;
  for (const cat of Object.keys(REQUEST_PATTERNS) as RequestCategory[]) {
    if (REQUEST_PATTERNS[cat].some((re) => re.test(t))) return cat;
  }
  return null;
}
