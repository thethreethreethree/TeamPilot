import { z } from "zod";
import { CATEGORY_REASONS, DEAL_CATEGORIES } from "../revenue/dealCategory";

/**
 * What an agent's trigger and actions may be, as the agents route accepts them (and rss_valid_agent, 0389, checks again
 * in the database). One copy: the route and the templates' test (E8) both use it.
 */
/**
 * 0469 (C-AI-18): conditions any trigger may carry (rss_valid_agent_when checks the same): a minimum deal amount and/or
 * only certain reps' deals. At least one when present. Declared on EVERY trigger below — zod drops a key an object
 * doesn't declare, which would save an agent without the conditions its maker set.
 */
export const WhenZ = z
  .object({ min_amount: z.number().min(0).max(1_000_000_000_000).optional(), reps: z.array(z.string().uuid()).min(1).max(50).optional() })
  .strict()
  .refine((w) => w.min_amount !== undefined || w.reps !== undefined, { message: "A condition needs a minimum amount or reps." });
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
  // 0469 (C-AI-19): a contact joins a deal, optionally only with one role.
  z.object({ kind: z.literal("contact_added"), role: z.enum(["decision_maker", "champion", "user"]).optional(), ...when }),
  // 0469 (C-AI-19): the deal's amount or close date changes.
  z.object({ kind: z.literal("field_changed"), field: z.enum(["amount", "close_date"]), ...when }),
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
]);
