/**
 * Ready-made trackers (RSS Phase 19a, 0423; Gong ledger F11.7 "pre-built trackers": switch on, not editable; founder picker
 * "Trackers & themes"). A small pack of keyword trackers a manager can switch on with one click — production had no
 * trackers at all, so the first real calls go untracked without one.
 *
 * Our own wording (Gong is research only). Whole-word, case-insensitive phrases, matched by the same matcher as any
 * keyword tracker (trackers.ts matchTracker). The pack is the single source of each ready-made tracker's name, side and
 * words: the route takes only its key, never words from the browser, so a ready-made tracker can't be edited.
 */
export type PackTracker = { key: string; name: string; side: "rep" | "customer" | "any"; phrases: string[]; why: string };

export const TRACKER_PACK: readonly PackTracker[] = [
  {
    key: "pricing",
    name: "Pricing talk",
    side: "any",
    phrases: ["price", "pricing", "how much", "cost", "costs", "budget", "discount", "per month", "monthly fee", "quote"],
    why: "Where money comes up — and who raises it first.",
  },
  {
    key: "next_steps",
    name: "Next steps",
    side: "any",
    phrases: ["next step", "next steps", "follow up", "follow-up", "send over", "send you", "set up a time", "book a time", "calendar invite", "talk again"],
    why: "Whether the call ends with an agreed next step.",
  },
  {
    key: "competitors",
    name: "Other providers",
    side: "customer",
    phrases: ["current provider", "other provider", "already have", "already use", "switching from", "competitor", "another company", "we use"],
    why: "When the customer mentions who they use now or who else they're looking at.",
  },
  {
    key: "timing",
    name: "Timing pushback",
    side: "customer",
    phrases: ["not right now", "bad time", "next month", "next quarter", "next year", "call me back", "not ready", "later on", "after the holidays"],
    why: "When the customer pushes the decision out.",
  },
  {
    key: "decision_makers",
    name: "Decision makers",
    side: "customer",
    phrases: ["my boss", "my manager", "my partner", "my wife", "my husband", "talk it over", "run it by", "sign off", "approve", "decision maker"],
    why: "When someone else has to say yes.",
  },
  {
    key: "contract",
    name: "Contract & cancellation",
    side: "any",
    phrases: ["contract", "agreement", "terms", "cancel", "cancellation", "early termination", "lock in", "commitment"],
    why: "Commitment and exit terms — often where a deal stalls.",
  },
  {
    // Economic Pulse (Gong gap C-CS-05: "tracks and alerts ... when economic triggers are mentioned"). An ordinary
    // pack tracker, so its share of calls, weekly trend, win rate with and without it and tracker_heard agents come
    // from the tracker machinery already built — no second engine. Customer side only: the rep saying "budget" is
    // pricing talk, the customer saying their budget was cut is the economy.
    key: "economy",
    name: "Economic pressure",
    side: "customer",
    phrases: [
      "the economy", "recession", "inflation", "interest rates", "downturn", "tariffs", "uncertain times",
      "budget cuts", "cut our budget", "budget is tight", "tight budget", "money is tight", "cutting costs", "cost cutting",
      "cut back", "tighten our belts", "spending freeze", "hiring freeze", "layoffs", "laid off", "business is slow",
      "prices went up", "everything costs more",
    ],
    why: "When customers bring up the economy, budget cuts, layoffs or rising prices — watch how often, and how those deals go.",
  },
];

export const PACK_KEYS = TRACKER_PACK.map((t) => t.key) as [string, ...string[]];

export function packTracker(key: string): PackTracker | null {
  return TRACKER_PACK.find((t) => t.key === key) ?? null;
}
