import type { Action, TriggerWithWhen } from "./agents";
import { QUIET_DAYS, RISK_FIX } from "../dealRisk";

/**
 * Agent templates (Engage plan E8; Gong F27.9): ready-made agents a manager starts from. A template only fills the
 * editor — nothing is saved until the manager presses Save, and they can change any part first. Code, not rows: a
 * template is a suggestion, not a company's setting. Every trigger and action here must pass the same checks as one the
 * manager writes (the agents route and rss_valid_agent, 0389); the test holds them to it.
 */
export type AgentTemplate = { key: string; name: string; why: string; trigger: TriggerWithWhen; actions: Action[] };

export const AGENT_TEMPLATES: AgentTemplate[] = [
  {
    key: "proposal_prep",
    name: "Proposal prep",
    why: "When a deal reaches “Proposal”, the brief is written and the rep has a to-do to send it.",
    trigger: { kind: "deal_stage", label: "Proposal" },
    actions: [{ kind: "brief" }, { kind: "notify", to: "rep" }, { kind: "todo", title: "Send the proposal", due_days: 2 }],
  },
  {
    key: "won_handoff",
    name: "Won-deal handoff",
    why: "When a deal is won, the brief is written for whoever takes the account over, and you're told.",
    trigger: { kind: "deal_stage", status: "won" },
    actions: [{ kind: "brief" }, { kind: "notify", to: "owner" }, { kind: "todo", title: "Introduce the customer to the person who takes the account over", due_days: 1 }],
  },
  {
    key: "close_in_7",
    name: "Close date in 7 days",
    why: "A week before an open deal's expected close date, the rep is reminded to confirm it.",
    trigger: { kind: "close_date_near", days: 7 },
    actions: [{ kind: "notify", to: "rep" }, { kind: "todo", title: "Confirm the close date with the customer", due_days: 1 }],
  },
  {
    key: "meeting_prep",
    name: "Meeting prep",
    why: "The day before a deal's booked call, the brief is written fresh and the rep is told, so they walk in prepared.",
    trigger: { kind: "next_call_tomorrow" },
    actions: [{ kind: "brief" }, { kind: "notify", to: "rep" }],
  },
  {
    key: "playbook_each_call",
    name: "Fill the playbook from each call",
    why: "When a call is added to a deal, the AI reads the deal's calls for each playbook element (with the lines it rests on) and the rep is told; the rep validates what's right.",
    trigger: { kind: "call_linked" },
    actions: [{ kind: "playbook" }, { kind: "notify", to: "rep" }],
  },
  {
    key: "gone_quiet",
    name: "Gone quiet",
    why: `When an open deal has had no call or reply within the company's gone-quiet limit (${QUIET_DAYS} days unless changed), counted from the day it was added if it has had none, the rep is told and given a to-do to reach out.`,
    trigger: { kind: "deal_gone_quiet" },
    actions: [{ kind: "notify", to: "rep" }, { kind: "todo", title: RISK_FIX.gone_quiet.slice(0, 200), due_days: 1 }],
  },
  // F27.1 (2026-12-06): more ready-made agents, each built only from triggers and actions the route already accepts.
  {
    key: "lost_review",
    name: "Lost-deal review",
    why: "When a deal is lost, you're told and the rep has a to-do to write down why, while it's fresh — so the next loss review has reasons, not guesses.",
    trigger: { kind: "deal_stage", status: "lost" },
    actions: [{ kind: "notify", to: "owner" }, { kind: "todo", title: "Write down why the deal was lost (what the customer said)", due_days: 2 }],
  },
  {
    key: "close_in_30",
    name: "Close date in 30 days",
    why: "A month before an open deal's expected close date, the brief is written fresh and the rep is told — time to fix what's missing, not just to confirm.",
    trigger: { kind: "close_date_near", days: 30 },
    actions: [{ kind: "brief" }, { kind: "notify", to: "rep" }],
  },
  {
    key: "brief_each_call",
    name: "Brief after each call",
    why: "When a call is added to a deal, the deal's brief is written again from all its calls, so anyone opening the deal reads where it stands now.",
    trigger: { kind: "call_linked" },
    actions: [{ kind: "brief" }],
  },
  {
    // 0486 (C-AI-59, Gong's "Accelerate pipeline agent"): speed to the first call on a new lead.
    key: "new_lead",
    name: "Follow up a new lead",
    why: "When a new deal is added, the rep is told and has a to-do to call within a day, so a fresh lead isn't left to cool.",
    trigger: { kind: "deal_created" },
    actions: [{ kind: "notify", to: "rep" }, { kind: "todo", title: "Call the new lead", due_days: 1 }],
  },
  // Gong builder 4 (C-ENG-04, Gong's follow-ups triggered on a call's outcome): what the rep does next after the call.
  {
    key: "follow_up_after_call",
    name: "Follow up after the call",
    why: "When a deal's call ends with “Follow up” or “Undecided” (a dial logged in Engage, or a recorded call's outcome), the rep is told and has a to-do to send the follow-up they promised, while the call is fresh.",
    trigger: { kind: "call_outcome", outcomes: ["follow_up", "undecided"] },
    actions: [{ kind: "notify", to: "rep" }, { kind: "todo", title: "Send the follow-up you promised on the call", due_days: 1 }],
  },
  // 0606 (C-ENG-04, Gong's follow-ups triggered on engagement): the buyer looked at what the rep sent.
  {
    key: "collateral_opened",
    name: "Follow up on opened collateral",
    why: "When the buyer opens collateral the rep added to an email from the deal, the rep is told and has a to-do to follow up today, while it is in front of them.",
    trigger: { kind: "collateral_opened" },
    actions: [{ kind: "notify", to: "rep" }, { kind: "todo", title: "Follow up on collateral opened on this deal (which piece: the deal's Overview)", due_days: 0 }],
  },
  // C-AI-60 (2027-01-02, Gong's always-on deal agents): act when a deal's warnings first add up to at risk.
  {
    key: "turned_at_risk",
    name: "Deal turned at risk",
    why: "When an open deal turns at risk on the board after a night it wasn't (two or more of its warnings, not counting a missing amount or to-do), its brief is written fresh and the rep is told, with a to-do to work on what the warnings say.",
    trigger: { kind: "deal_at_risk" },
    actions: [{ kind: "brief" }, { kind: "notify", to: "rep" }, { kind: "todo", title: "Work on what put this deal at risk (its warnings are on the deal)", due_days: 1 }],
  },
  // C-AI-60 accounts (2027-01-02, Gong's always-on account agents): act when an engaged account goes quiet.
  {
    key: "account_disengaging",
    name: "Account going quiet",
    why: "When an account that was talking with you goes quiet (Disengaging on the accounts list: no call or reply for 30 days), the brief of its main deal is written fresh and the rep is told, with a to-do to reach out this week.",
    trigger: { kind: "account_disengaging" },
    actions: [{ kind: "brief" }, { kind: "notify", to: "rep" }, { kind: "todo", title: "Reach out to this account: it has gone quiet (Disengaging on the accounts list)", due_days: 3 }],
  },
  {
    key: "meeting_booked",
    name: "Meeting booked",
    why: "When a deal's call ends with “Meeting booked”, the deal's brief is written from its calls and the rep has a to-do to send the invite and a short recap today.",
    trigger: { kind: "call_outcome", outcomes: ["meeting_booked"] },
    actions: [{ kind: "brief" }, { kind: "todo", title: "Send the meeting invite and a short recap", due_days: 0 }],
  },
];
