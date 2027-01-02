import { z } from "zod";
import { CATEGORY_REASONS, DEAL_CATEGORIES } from "../revenue/dealCategory";
import { DEFAULT_OUTCOMES } from "./flows";
import { OUTCOME_LABELS, OUTCOME_ORDER } from "../../v5/outcomeLabels";

/**
 * 0472 (C-ENG-04): the call outcomes a "call ends with an outcome" trigger may name — Engage's dial outcomes (flows.ts
 * DEFAULT_OUTCOMES) and a recorded call's outcome (outcomeLabels.ts). rss_valid_agent checks the same list; the test
 * holds this copy to both sources, so a new outcome can't be added to one and not here.
 */
/** 0505: the tags an agent may watch — a narrower set than commentTags.ts allows, so a saved tag is always one a comment can carry. */
export const AGENT_TAG = /^[a-z0-9_-]{1,40}$/;
export const CALL_OUTCOME_KEYS = [
  "no_voicemail", "left_voicemail", "not_in_service", "busy", "follow_up", "meeting_booked", "bad_timing", "has_solution",
  "wrong_person", "wrong_number", "referral", "not_a_fit", "opt_out", "hung_up", "gatekeeper", "not_interested",
  "sold", "no_sale", "no_contact", "undecided",
] as const;
export type CallOutcomeKey = (typeof CALL_OUTCOME_KEYS)[number];
/** The words for an outcome: Engage's label first (follow_up is in both lists), then the recorded call's. */
export function callOutcomeWord(key: string): string {
  const dial = DEFAULT_OUTCOMES.find((o) => o.key === key);
  if (dial) return dial.label;
  return (OUTCOME_ORDER as string[]).includes(key) ? OUTCOME_LABELS[key as keyof typeof OUTCOME_LABELS] : key;
}

/**
 * What an agent's trigger and actions may be, as the agents route accepts them (and rss_valid_agent, 0389, checks again
 * in the database). One copy: the route and the templates' test (E8) both use it.
 */
/**
 * 0469 (C-AI-18): conditions any trigger may carry (rss_valid_agent_when checks the same): a minimum deal amount and/or
 * only certain reps' deals. At least one when present. Declared on EVERY trigger below — zod drops a key an object
 * doesn't declare, which would save an agent without the conditions its maker set.
 */
// 0506 (C-DEAL-57): and/or the deal is at one of these stages (names, 1 to 20) — so a conversation trigger (a tracker
// heard, a comment tag, a call outcome) can be combined with where the deal stands.
export const WhenZ = z
  .object({ min_amount: z.number().min(0).max(1_000_000_000_000).optional(), reps: z.array(z.string().uuid()).min(1).max(50).optional(), stages: z.array(z.string().trim().min(1).max(60)).min(1).max(20).optional(), match: z.enum(["all", "any"]).optional() })
  .strict()
  .refine((w) => w.min_amount !== undefined || w.reps !== undefined || w.stages !== undefined, { message: "A condition needs a minimum amount, reps or stages." });
const when = { when: WhenZ.optional() };

export const TriggerZ = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("deal_stage"), status: z.enum(["open", "won", "lost"]).optional(), label: z.string().trim().min(1).max(60).optional(), ...when }),
  // 0380: a tracker first heard on one of a deal's calls. It must be one of the company's trackers.
  z.object({ kind: z.literal("tracker_heard"), tracker_id: z.string().uuid(), ...when }),
  // 0382: an open deal's expected close date is this many days away (the nightly job; needs CRON_SECRET).
  z.object({ kind: z.literal("close_date_near"), days: z.number().int().min(1).max(60), ...when }),
  // 0389 (E8): an open deal has gone quiet (dealRisk's rule, checked nightly). Nothing but the kind.
  z.object({ kind: z.literal("deal_gone_quiet"), ...when }),
  // 0390 (E11): an open deal's next call is tomorrow (the company's day, checked nightly). Nothing but the kind.
  z.object({ kind: z.literal("next_call_tomorrow"), ...when }),
  // 0392 (E12): a call is added to a deal. Nothing but the kind.
  z.object({ kind: z.literal("call_linked"), ...when }),
  // 0486 (C-AI-59): a deal is added. Nothing but the kind.
  z.object({ kind: z.literal("deal_created"), ...when }),
  // 0606 (C-ENG-04): the buyer opened collateral sent from the deal (0603's counted opens). Nothing but the kind.
  z.object({ kind: z.literal("collateral_opened"), ...when }),
  // C-AI-60 (2027-01-02): an open deal turns at risk (dealRisk's level, checked nightly). Nothing but the kind.
  z.object({ kind: z.literal("deal_at_risk"), ...when }),
  // 0628 (C-AI-60): an account turns Disengaging (activity.ts's rule, checked nightly), acted on through one of its deals
  // (accountQuiet.ts accountActingDeal). Nothing but the kind.
  z.object({ kind: z.literal("account_disengaging"), ...when }),
  // 0505 (C-CI-85): a #tag in a manager's comment on a deal's call. The SQL rule (rss_valid_agent) is the same pattern.
  z.object({ kind: z.literal("comment_tagged"), tag: z.string().trim().toLowerCase().transform((t) => t.replace(/^#/, "")).pipe(z.string().regex(AGENT_TAG)), ...when }),
  // 0469 (C-AI-19): a contact joins a deal, optionally only with one role.
  z.object({ kind: z.literal("contact_added"), role: z.enum(["decision_maker", "champion", "user"]).optional(), ...when }),
  // 0469 (C-AI-19): the deal's amount or close date changes. 0550: or a company field by its id (field "custom"); the
  // id only with "custom", always with it (the SQL rule, rss_valid_agent, is the same pairing).
  z.object({ kind: z.literal("field_changed"), field: z.enum(["amount", "close_date", "custom"]), field_id: z.string().regex(/^[a-z0-9][a-z0-9_-]{0,39}$/).optional(), ...when })
    .refine((t) => (t.field === "custom") === (t.field_id !== undefined), { message: "Pick one of your company's fields." }),
  // 0472 (C-ENG-04): a call ends with one of these outcomes — an Engage dial's or a recorded call's.
  z.object({
    kind: z.literal("call_outcome"),
    outcomes: z.array(z.enum(CALL_OUTCOME_KEYS)).min(1).max(20).refine((o) => new Set(o).size === o.length, { message: "Each outcome once." }),
    ...when,
  }),
]);
export const ActionZ = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("brief") }),
  z.object({ kind: z.literal("notify"), to: z.enum(["rep", "owner"]) }),
  z.object({ kind: z.literal("todo"), title: z.string().trim().min(1).max(200), due_days: z.number().int().min(0).max(365).optional() }),
  z.object({ kind: z.literal("webhook") }),
  // 0392 (E12): read the playbook from the deal's calls (the AI Deal Reviewer).
  z.object({ kind: z.literal("playbook") }),
  // 0471 (C-AI-09): answer the company's AI fields from the deal's calls, as the deal panel's "Fill from calls".
  z.object({ kind: z.literal("fields") }),
  // 0432 (E24, F27.4): enrol the deal's contacts (or only those with one role) in a flow, as the deal's rep.
  z.object({ kind: z.literal("add_to_flow"), flow_id: z.string().uuid(), role: z.enum(["decision_maker", "champion", "user"]).optional() }),
  // 0469 (C-AI-20): put the deal in a forecast category, with a reason — the fixed lists (dealCategory.ts, 0412).
  z.object({ kind: z.literal("set_category"), category: z.enum(DEAL_CATEGORIES), reason: z.enum(CATEGORY_REASONS) }),
  // 0507 (C-AI-24): run one of the company's on-demand agents over the deal's calls; its answer becomes a deal note.
  z.object({ kind: z.literal("on_demand"), agent_id: z.string().uuid() }),
]);
