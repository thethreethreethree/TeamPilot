#!/usr/bin/env node
//
// scripts/rls-audit.mjs — RLS policy completeness audit.
//
// What it does
// ────────────
// Statically parses supabase/migrations/*.sql to build a map of:
//   - which tables have RLS enabled,
//   - which policies (per operation) have been declared against each table,
// then asserts that every RLS-enabled table has policies covering the
// operations it actually needs. Missing operations are surfaced as
// findings.
//
// Why it exists
// ─────────────
// Postgres RLS is opt-in PER OPERATION. If you `alter table X enable row
// level security` but only write a `select` policy, then INSERT/UPDATE/
// DELETE are silently denied for non-service-role callers — and DELETE
// has a particularly nasty failure mode: it returns success with 0
// rows affected, leaving the caller convinced the row is gone when it
// is still there. This bit us in the user-visible pin/unpin loop and
// in the cascade chain when deleting test companies.
//
// The §1.7 audit caught these one at a time. This script makes the
// whole class of bug impossible to ship: it must either declare a
// policy for the operation OR explicitly allowlist the omission with a
// reason. Same shape as the theme-audit script's discipline.
//
// Allowlist
// ─────────
// Some tables INTENTIONALLY omit operations because the constitution
// requires it. Most notably the §3.1 append-only chain (events,
// signals, chat_messages, decision_dialogues, resolutions): no row
// should ever be updated or deleted by application code; they are
// historical record. The allowlist documents which omissions are
// intentional and WHY.
//
// Anything not in the allowlist and not policy-covered is a finding.
//
// Usage
// ─────
//   node scripts/rls-audit.mjs               # report, exit 1 if findings
//   node scripts/rls-audit.mjs --verbose     # also list per-table policies

import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const VERBOSE = process.argv.includes("--verbose");

// Default is the real migrations dir; RLS_AUDIT_DIR lets the regression test point the same
// analysis at a fixture directory without duplicating the logic. Backward-compatible: unset
// in every real run (CI, `npm run rls:audit`), so production behavior is unchanged.
const MIGRATIONS_DIR = process.env.RLS_AUDIT_DIR || "supabase/migrations";
const OPS = ["select", "insert", "update", "delete"];

// ─── Intentional omissions allowlist ──────────────────────────────────
//
// Each entry: table.operation → reason. The reason MUST be a concrete
// constitutional or design statement, not "we don't think we need it".
// "We don't think we need it" means we haven't decided; either decide
// and add a policy, or decide and add an allowlist entry. The audit
// refuses ambiguous omissions.

const ALLOWLIST = new Map([
  // §3.1 append-only chain — events, signals, brain_evolution_events
  // are HISTORICAL RECORD. They are written by the system (triggers,
  // RPCs) and read by analysis paths; they are never updated or
  // deleted by application code. The cascade DELETE that arrives when
  // the parent company is removed is handled by FK cascades, which
  // bypass policy checks at the SQL-level (Postgres routes cascades
  // through table owner).
  // 0172 scheduled-report delivery log. The ABSENCE of these three policies is the control, not an
  // oversight — which is exactly the kind of deliberate gap this allowlist exists to distinguish from a
  // careless one.
  //   insert: only the DEFINER RPC (fin_record_report_delivery) writes here. A client that could insert
  //           could forge a 'sent' for a delivery that never happened.
  //   update/delete: append-only via `do instead nothing` RULES, which bind the SERVICE ROLE too — so the
  //           delivery worker cannot erase a failure it caused. A delivery that silently stops is worse
  //           than one that never existed: the recipient believes no news is good news.
  // 0180 inventory. Each absence is a control, not an oversight.
  //   items.delete: an item with movement history is the ONLY record of what was received and sold. Deleting
  //     it would erase the audit trail of stock that physically existed — deactivate (is_active) instead.
  //   movements.*: written by the DEFINER RPCs only, and append-only via RULES (which bind the service role
  //     too). A client that could INSERT could forge a receipt and manufacture inventory value out of
  //     nothing; one that could UPDATE or DELETE could erase a theft. The movement log IS the inventory's
  //     audit trail — a system that can rewrite it can hide a shortfall.
  ["fin_inventory_items.delete", "0180 an item with movements is the record of stock that existed; deactivate, never delete."],
  ["fin_inventory_movements.insert", "0180 DEFINER RPCs only — a client insert could forge a receipt and manufacture inventory value."],
  ["fin_inventory_movements.update", "0180 append-only (RULE) — a rewritable movement log can hide a theft."],
  ["fin_inventory_movements.delete", "0180 append-only (RULE) — deleting a movement erases the evidence of a shortfall."],
  // 0235 team_passwords — service-role-only BY DESIGN. The secret is a DISTRIBUTABLE shared onboarding credential
  // an admin hands to a new member (their first-login password), so it must be admin-VIEWABLE — but only through
  // the admin-gated, company-pinned /api/team/passwords route (service-role, which bypasses RLS). RLS deny-all
  // (no policies) means NO authenticated/anon client may read a secret or write a row directly. A per-op policy
  // would either leak the secret to non-admins (select) or let a member forge/alter/revoke a company credential
  // (insert/update/delete). The absence IS the control.
  ["team_passwords.select", "0235 service-role-only: the secret is admin-viewable only via the admin-gated route; no client may read it directly."],
  ["team_passwords.insert", "0235 service-role-only: only the admin-gated, company-pinned route creates passwords; a client insert could forge a company's credential."],
  ["team_passwords.update", "0235 service-role-only: change/title edits go through the admin-gated route; a client update could alter another team's onboarding credential."],
  ["team_passwords.delete", "0235 service-role-only: soft-delete via the admin-gated route; a client delete could revoke a company's credential."],

  // 0247 door home screen. Each absence is a control, not an oversight.
  //   goal.delete: a manager SETS/UPDATES a rep's daily goal; there is no delete workflow — a stale goal is
  //     overwritten, not removed. (select = rep or manager; insert/update = manager-only, already policied.)
  //   day_target.update/delete: the day target is FROZEN by design (03/05-number-logic — a target that moves
  //     during the day rewards stopping). It is insert-only per rep per local_date; a new day writes a new row.
  // 0252 Pitch Score system. Every absence below is a control, and they share one reason: a rep must
  // never be able to influence their own score, and a manager must never be able to correct one
  // invisibly. Scoring is done server-side with the service role; the only client-writable surfaces
  // are the rep's own door count and the two pattern actions the rep board offers.
  //   rubric_config.*: versioned scoring config, written by migration/service-role only. pitch_scores pin
  //     rubric_version, so EDITING a version in place would silently re-interpret every score already
  //     awarded under it — the reason a change means a new version, never an update.
  //   pitch_scores.* / pitch_score_elements.* / pitch_score_events.*: written by the scoring engine.
  //     A rep who could insert would
  //     award themselves a Hit; one who could update could erase the evidence behind a violation. The
  //     rubric is explicit that bonuses come from the recording and "never from rep self-reporting".
  //     Corrections exist — they go through score_overrides, which is logged.
  // (rep_activity, patterns, pattern_events, recording_comments and score_overrides were in an
  //  earlier draft of 0252 and were removed: they back Projects 3 to 5 and had no application code,
  //  which the invariant audit correctly rejected. Their allowlist entries land with their migrations.)
  ["rubric_config.insert", "0252 versioned scoring config — service-role/migration only; a client insert could introduce a rubric nobody ratified."],
  ["rubric_config.update", "0252 a version is immutable once scores reference it — editing one re-interprets every score already awarded under it."],
  ["rubric_config.delete", "0252 pitch_scores pin rubric_version; deleting a version would orphan the explanation of every score computed under it."],
  // RENAMED 2026-09-21 (pitches → pitch_scores, pitch_elements → pitch_score_elements, pitch_events
  // → pitch_score_events). The old name collided with the Door Log's `pitches` from 0215, and the
  // collision was hiding a real gap HERE: pitch_scores.insert/update had no allowlist entry and the
  // audit reported green, because it was seeing the door-log table's policies under the same name.
  // Both symptoms of one bug, and only the rename made the second one visible.
  ["pitch_scores.insert", "0252 scores are written ONLY by store_pitch_score (service-role RPC) — a client insert is a rep awarding themselves a score."],
  ["pitch_scores.update", "0252 a stored score is the record of what happened; a re-score replaces it through the same RPC, and any other edit is an invisible correction."],
  ["pitch_scores.delete", "0252 deleting a score erases a rep's evidence trail and their dispute's subject; a wrong score is re-scored or overridden, never removed."],
  // 0258 Pattern Interrupt. Same shape and the same reason as the 0252 tables above: detection runs
  // server-side under the service role, and every human action is an APPENDED pattern_event rather
  // than an edit. A pattern is a claim about a named person shown to their manager, which is why a
  // client may read one and may never author one.
  ["patterns.insert", "0258 detection runs server-side on every scored pitch; a client insert is a rep opening (or a manager fabricating) a pattern about someone that no pitch supports."],
  ["patterns.update", "0258 the row holds what was true AT DETECTION — misses, applicable count, strip, frozen cost. Editing it rewrites the evidence that justified surfacing it; status is derived from pattern_events, never stored, so there is nothing here a human should change."],
  ["patterns.delete", "0258 deleting a pattern erases the coaching history attached to it and the rep's fixed-pattern credit; a pattern that should not have opened is closed with a 'fixed' event, which leaves the record."],
  ["pattern_events.insert", "0258 written by the API routes behind Mark as coached / Add note / Assign drill / Reviewed / This clip looks wrong, each stamping the caller as actor. A direct client insert would let a rep forge 'coached' and clear their own stalled flag."],
  ["pattern_events.update", "0258 §3.1 append-only: the log is the audit trail for coaching actions, and an editable 'coached at' would make the Stalled rule (7+ days) unfalsifiable."],
  ["pattern_events.delete", "0258 §3.1 append-only; deleting a rep_reviewed event would silently re-raise the AWAITING REP REVIEW count against someone who did review it."],
  // 0259 recording_comments. A manager speaking to a rep about a specific second of their
  // recording, delivered to them. Written server-side by the route that stamps the author.
  ["recording_comments.insert", "0259 the route stamps author_id from the session; a client insert puts a manager's name on words they did not write."],
  ["recording_comments.update", "0259 §3.1 append-only — once a comment is sent the rep has read it, and an editable row lets a manager revise what they said with only the rep's memory as the record. A correction is a new comment."],
  ["recording_comments.delete", "0259 same: deleting a sent comment unsays something the rep was notified about, leaving them holding a reference to a row that no longer exists."],
  // 0260 recording_share_events. The rep's permission for "Save as team example", held as an
  // append-only log so the question "was she asked, and what did she say" stays answerable.
  // INSERT is deliberately split: the rep's answer has a policy (actor_id = auth.uid() AND the
  // pitch is theirs), and only the manager's `requested` half is route-written.
  ["recording_share_events.update", "0260 §3.1 append-only — the whole point of a log over a boolean is that a grant and a later revocation both survive. An editable row lets a revocation be turned back into a grant with nothing on the record."],
  ["recording_share_events.delete", "0260 deleting a `declined` would make a rep who said no indistinguishable from one who was never asked — which is precisely the state A10 forbids, since the clip would then be re-requested as if for the first time."],
  ["pitch_score_elements.insert", "0252 written by the scoring engine — a client insert would let a rep award themselves a Hit."],
  ["pitch_score_elements.update", "0252 grades are evidence; corrections go through the logged score_overrides path, not a silent edit."],
  ["pitch_score_elements.delete", "0252 deleting a graded element would remove the evidence behind a score without changing the score."],
  ["pitch_score_events.insert", "0252 bonuses come from the recording, never rep self-reporting — a client insert is a self-awarded bonus."],
  ["pitch_score_events.update", "0252 a rep who could update could erase the evidence behind a violation; corrections go through score_overrides."],
  ["pitch_score_events.delete", "0252 same as update — a deletable violation is an unenforced one."],
  // 0282 RSS Phase 7: training scenarios, assignments, due changes, attempts.
  ["call_categories.insert", "0367 written by /api/coach/remote/call-categories after the company-admin check; company and created_by from auth."],
  ["call_categories.update", "0367 only the route stamps retired_at once; a trigger forbids any other change."],
  ["call_categories.delete", "0367 retire, never delete (DB rule too): picks reference the category."],
  ["call_category_picks.insert", "0367 written by /api/coach/remote/[id]/category for the call's own rep after the caller's client opens the call."],
  ["call_category_picks.update", "0367 §3.1 (DB rule too): a new pick is a new row; the latest wins."],
  ["call_category_picks.delete", "0367 §3.1 (DB rule too): the history of picks stays."],
  ["brief_templates.insert", "0364 written by /api/coach/remote/brief-templates after requireSalesCoachManager; company and created_by from auth."],
  ["brief_templates.update", "0364 only the route stamps retired_at once; a trigger forbids any other change."],
  ["brief_templates.delete", "0364 retire, never delete (DB rule too): stored answers reference the template."],
  ["custom_briefs.insert", "0364 written by /api/coach/remote/[id]/custom-brief after the caller's own client opens the call (RLS: rep or tree, hidden calls)."],
  ["custom_briefs.update", "0364 §3.1 (DB rule too): an answer is stored once per transcript version; only legal erasure may touch it."],
  ["custom_briefs.delete", "0364 §3.1.1: only rss_erase_sessions deletes these (the rule yields to rss.erasure)."],
  ["saved_search_shares.insert", "0362 written by /api/coach/remote/saved-searches/events after the owner and manager checks; company from auth."],
  ["saved_search_shares.update", "0362 §3.1 (DB rule too): a share is a fact; unsharing is a new row."],
  ["saved_search_shares.delete", "0362 §3.1 (DB rule too): the history of shares stays."],
  ["training_course_due_changes.insert", "0358 written by /api/coach/remote/course-assignments PATCH (managers, tree-checked); a rep never moves their own due date."],
  ["training_course_due_changes.update", "0358 §3.1 (DB rule too): a due change is a fact; the next one is a new row."],
  ["training_course_due_changes.delete", "0358 §3.1 (DB rule too): the history of due dates stays."],
  ["training_courses.insert", "0355 written by /api/coach/remote/courses after requireSalesCoachManager; company and created_by stamped from auth."],
  ["training_courses.update", "0355 only the route stamps retired_at once; a trigger forbids any other change (a rep's progress keeps its meaning)."],
  ["training_courses.delete", "0355 retire, never delete (DB rule too): assignments reference the course."],
  ["training_course_steps.insert", "0355 written by /api/coach/remote/courses (managers): each save appends a whole new version."],
  ["training_course_steps.update", "0355 §3.1 (DB rule too): a changed lesson is a new version, never an edit. 0428: the rule yields only to legal erasure (rss_erase_sessions, §3.1.1), which clears a lesson's pointer to an erased call."],
  ["training_course_steps.delete", "0355 §3.1 (DB rule too): earlier versions stay; the current course is the highest version."],
  ["training_course_assignments.insert", "0355 written by /api/coach/remote/course-assignments after requireSalesCoachManager and treeFilterRepsChecked."],
  ["training_course_assignments.update", "0355 §3.1 (DB rule too): an assignment is never edited."],
  ["training_course_assignments.delete", "0355 §3.1 (DB rule too): an assignment is never removed; its completions reference it."],
  ["training_step_completions.insert", "0355 written by /api/coach/remote/course-assignments PUT for the rep's OWN assignment and a lesson in the current version."],
  ["training_step_completions.update", "0355 §3.1 (DB rule too): a completion is a fact, never edited."],
  ["training_step_completions.delete", "0355 §3.1 (DB rule too): a completion is never removed (an undo would be its own row)."],
  ["training_scenarios.insert", "0282 written by /api/coach/remote/scenarios after requireSalesCoachManager; created_by stamped from auth."],
  ["training_scenarios.update", "0282 only the route stamps retired_at once; a trigger forbids any other change (attempts keep their meaning)."],
  ["training_scenarios.delete", "0282 retire, never delete (DB rule too): assignments reference the scenario."],
  ["training_assignments.insert", "0282 written by /api/coach/remote/assignments after the tree filter (treeFilterReps); a client insert could assign outside the manager's team."],
  ["training_assignments.update", "0282 §3.1 (DB rule too): a due-date change is a row in training_due_changes."],
  ["training_assignments.delete", "0282 §3.1 (DB rule too)."],
  ["training_due_changes.insert", "0282 written by the assignments route (managers, tree-checked); a rep never moves their own due date."],
  ["training_due_changes.update", "0282 §3.1 append-only (DB rule too)."],
  ["training_due_changes.delete", "0282 §3.1 append-only (DB rule too)."],
  ["training_scenario_stages.insert", "0310 written by /api/coach/remote/scenarios/stages (managers, company-pinned, scenario checked); a client insert could tag scenarios without being a manager."],
  ["training_scenario_stages.update", "0310 §3.1 append-only: untagging is a new is_on=false row (DB rule too)."],
  ["training_scenario_stages.delete", "0310 §3.1 append-only (DB rule too)."],
  ["tracker_goals.insert", "0318 written only by the adoption route's PUT after requireSalesCoachManager and a company-pinned tracker check."],
  ["tracker_goals.update", "0318 §3.1 append-only: a new goal is a new row (DB rule too)."],
  ["tracker_goals.delete", "0318 §3.1 append-only; clearing a goal is a row with no target (DB rule too)."],
  ["training_scenario_elements.insert", "0326 written only by the scenarios/elements route's PUT after requireSalesCoachManager, a company-pinned scenario check and a real rubric item."],
  ["training_scenario_elements.update", "0326 §3.1 append-only: untagging is a new row with is_on false (DB rule too)."],
  ["training_scenario_elements.delete", "0326 §3.1 append-only (DB rule too)."],
  ["recording_comment_revisions.insert", "0333 written only by the comment route's PATCH after requireSalesCoachManager, a company-pinned comment read, an author check and a not-removed check."],
  ["recording_comment_revisions.update", "0333 §3.1 append-only: an edit or removal is a new revision row (DB rule too)."],
  ["recording_comment_revisions.delete", "0333 §3.1 append-only (DB rule too)."],
  ["notification_mutes.insert", "0334 written only by /api/me/notification-mutes PUT with the user and company from the session; the CHECK allows only the four FYI types."],
  ["notification_mutes.update", "0334 §3.1 append-only: a change is a new row (DB rule too)."],
  ["notification_mutes.delete", "0334 §3.1 append-only (DB rule too)."],
  ["call_access_grants.insert", "0336 written only by /api/coach/remote/[id]/grants POST after an isAdmin check, a company-pinned call read and a same-company grantee check; audited."],
  ["call_access_grants.update", "0336 §3.1 append-only: a revoke is a row in call_access_revocations (DB rule too)."],
  ["call_access_grants.delete", "0336 §3.1 append-only (DB rule too)."],
  ["call_access_revocations.insert", "0336 written only by /api/coach/remote/[id]/grants DELETE after an isAdmin check on a company-pinned grant; audited."],
  ["call_access_revocations.update", "0336 §3.1 append-only (DB rule too)."],
  ["call_access_revocations.delete", "0336 §3.1 append-only (DB rule too)."],
  ["hide_phrases.insert", "0337 written only by /api/coach/remote/hide-phrases POST after an isAdmin check, company-pinned; audited."],
  ["hide_phrases.update", "0337 §3.1 append-only (DB rule too)."],
  ["hide_phrases.delete", "0337 §3.1 append-only (DB rule too)."],
  ["hide_phrase_retirements.insert", "0337 written only by /api/coach/remote/hide-phrases DELETE after an isAdmin check on a company-pinned phrase; audited."],
  ["hide_phrase_retirements.update", "0337 §3.1 append-only (DB rule too)."],
  ["hide_phrase_retirements.delete", "0337 §3.1 append-only (DB rule too)."],
  ["call_hides.insert", "0337 written only by scanCallForHidePhrases (service role) when a transcript lands or an admin adds a phrase; the company is the call's own."],
  ["call_hides.update", "0337 §3.1 append-only (DB rule too)."],
  ["call_hides.delete", "0337 §3.1 append-only (DB rule too)."],
  ["call_unhides.insert", "0337 written only by /api/coach/remote/[id]/hidden POST after an isAdmin check on a company-pinned active hide; audited."],
  ["call_unhides.update", "0337 §3.1 append-only (DB rule too)."],
  ["call_unhides.delete", "0337 §3.1 append-only (DB rule too)."],
  ["saved_search_events.insert", "0342 written only by /api/coach/remote/saved-searches/events after checking the search is the caller's own (owner + company pinned)."],
  ["saved_search_events.update", "0342 §3.1 append-only (DB rule too)."],
  ["saved_search_events.delete", "0342 §3.1 append-only (DB rule too)."],
  ["agents.delete", "0379 an agent is never deleted (DB rule); retiring it is the end of its life, and its runs keep pointing at it."],
  ["on_demand_agents.delete", "0389 an on-demand agent is never deleted (DB rule); retiring it is the end of its life (E9)."],
  ["agent_runs.insert", "0379 written only by the agent runner (service role, runAgent), after rss_agent_can_see confirms the owner may see the deal."],
  ["agent_runs.update", "0379 §3.1 append-only (DB rule)."],
  ["agent_runs.delete", "0379 §3.1 append-only (DB rule)."],
  ["agent_run_decisions.update", "0508 §3.1 append-only (DB rule): an owner's decision on a waiting run is never changed."],
  ["agent_run_decisions.delete", "0508 §3.1 append-only (DB rule): a decision is never removed."],
  ["company_agent_policies.update", "0597 §3.1 append-only (DB rule): a changed policy is a new row; the latest is the policy."],
  ["company_agent_policies.delete", "0597 §3.1 append-only (DB rule): a policy row is never removed; no row means no company limits."],
  ["research_reports.insert", "0598 no insert policy on purpose: written only by the deal and account research routes with the service role, after the caller's own client opened the deal or account, its calls and its record; company from that row."],
  ["research_reports.update", "0598 §3.1 append-only (DB rule; yields only to erasure, 0285's pattern): a stale report is replaced by a new row for the new basis."],
  ["research_reports.delete", "0598 §3.1 append-only except legal erasure (triggers on the erase paths' own writes, and rss_erase_brief_mentions)."],
  ["personal_deal_field_sets.update", "0600 append-only (DB rule): a person's field list changes by a new row naming the one it replaced; the latest is theirs."],
  ["personal_deal_field_sets.delete", "0600 append-only (DB rule): an older list stays on record; a removed field is left off the newer list."],
  ["personal_deal_field_values.update", "0600 append-only (DB rule, yields only to erasure, 0285's pattern): the current value is the latest row."],
  ["personal_deal_field_values.delete", "0600 append-only except legal erasure (which blanks the words and keeps the row)."],
  ["support_requests.update", "0602 append-only through RLS (no update policy, no rule so a removed person's set-null and a removed company's cascade still work): a report is sent once."],
  ["support_requests.delete", "0602 append-only through RLS: a sent report stays sent; it goes only with its report or its company (cascade)."],
  ["support_request_events.update", "0602 append-only through RLS: what support said, and the sender's replies, are never changed; the latest status is the current one."],
  ["support_request_events.delete", "0602 append-only through RLS: a status or a reply is never removed; it goes only with its request (cascade)."],
  ["collateral_links.update", "0603 append-only through RLS (no update policy, no rule so a removed person's set-null and a removed deal's cascade still work): a sent link leads where it led when it was sent."],
  ["collateral_links.delete", "0603 append-only through RLS: a sent link stays on the deal's record; it goes only with its deal or its company (cascade)."],
  ["collateral_link_opens.insert", "0603: an open is counted only by record_collateral_open() (security definer, called by the public /l/<token> page, at most 100 an hour per link); no person adds one directly."],
  ["collateral_link_opens.update", "0603 append-only through RLS: a counted open is never changed."],
  ["collateral_link_opens.delete", "0603 append-only through RLS: a counted open is never removed; it goes only with its link (cascade)."],
  ["live_listens.insert", "0609 written only by the live-audio route (service role) after the caller's own client proves they can open the live call; a client insert could claim someone listened, or hide that they did."],
  ["live_listens.update", "0609 append-only through RLS (no update policy, no rule so a removed person's set-null and a removed call's cascade still work): when a listen started is never changed."],
  ["live_listens.delete", "0609 append-only through RLS: a listen stays on the call for its rep to see; it goes only with the call or the company (cascade)."],
  ["live_tips.insert", "0614 written only by the live-tips route (service role) after the caller's own client proves they can open the live call and they are on its listen record; a client insert could put words on a call in someone else's name."],
  ["live_tips.update", "0614 append-only through RLS (no update policy, no rule so a removed person's set-null and a removed call's cascade still work): a tip the rep saw is never changed afterwards."],
  ["live_tips.delete", "0614 append-only through RLS: a tip stays on the call for its rep to read; it goes only with the call or the company (cascade)."],
  ["sales_plays.update", "0619 a launched play is never edited: its messages, reps and days are what its report measures against; a change is a new play, and stopping is a sales_play_stops row."],
  ["sales_plays.delete", "0619 a play stays on the record with its report; it goes only with the company (cascade). Stopping early is sales_play_stops."],
  ["sales_play_stops.update", "0619 append-only through RLS: who stopped a play and when is never changed."],
  ["sales_play_stops.delete", "0619 append-only through RLS: a stopped play stays stopped; it goes only with its play (cascade)."],
  ["erased_call_tracker_facts.insert", "0622 written only by a trigger on the tracker-hit delete inside an erasure (rss_erase_sessions, rss.erasure on); a client insert could mark a required message as heard on a deal and pass its stage checklist."],
  ["erased_call_tracker_facts.update", "0622/0623 append-only: no update policy, and no role but the owner holds update: that a tracker fired on an erased call never changes."],
  ["erased_call_tracker_facts.delete", "0622/0623 append-only: no delete policy, and no role but the owner holds delete: the fact stays for the deal's stage checklist."],
  ["erased_call_tracker_facts.select", "0623 (review round 76): no person reads it; only rss_stage_missing does, as its owner. A select policy showed facts of calls hidden from the reader, and for a one-phrase customer-side tracker a fact says what the matched phrase said."],
  ["erased_call_deal_facts.insert", "0624 written only by a statement trigger on the transcript-line delete inside an erasure (rss_erase_sessions, rss.erasure on); a client insert could clear a deal's ghosted or no-pricing warning."],
  ["erased_call_deal_facts.update", "0624 append-only: no update policy or grant, and the service role reads only: that the customer spoke or pricing came up on an erased call never changes."],
  ["erased_call_deal_facts.delete", "0624 append-only: no delete policy or grant; a fact goes only with its call or company (cascade), so a deal's warnings keep reading it."],
  ["coaching_plans.insert", "0509 written by /api/coach/remote/coaching-plans after the manager and tree checks (treeAllowsRepChecked); a client insert could plan for a rep outside the manager's team."],
  ["coaching_plans.update", "0509 §3.1 append-only (DB rule): a changed plan is a new plan and the old one is ended."],
  ["coaching_plans.delete", "0509 §3.1 append-only (DB rule): a plan is never removed."],
  ["coaching_plan_ends.insert", "0509 written by /api/coach/remote/coaching-plans after the manager and tree checks; once per plan (unique)."],
  ["coaching_plan_ends.update", "0509 §3.1 append-only (DB rule)."],
  ["coaching_plan_ends.delete", "0509 §3.1 append-only (DB rule): ending a plan is never undone."],
  ["agent_fires.select", "0383 the nightly job's claim, read only by the service role (revenue/daily.ts); nobody reads it through the API."],
  ["agent_fires.insert", "0383 written only by the nightly job (service role): the claim before a date trigger acts."],
  ["agent_fires.update", "0383 §3.1 append-only (DB rule)."],
  ["agent_fires.delete", "0383 §3.1 append-only (DB rule)."],
  ["forecast_reminders.select", "0391 the nightly job's reminder claim, read only by the service role (revenue/forecastReminders.ts)."],
  ["forecast_reminders.insert", "0391 written only by the nightly job (service role): the claim before a forecast reminder is sent."],
  ["forecast_reminders.update", "0391 §3.1 append-only (DB rule)."],
  ["forecast_reminders.delete", "0391 §3.1 append-only (DB rule)."],
  ["deal_splits.update", "0394 §3.1 append-only (DB rule): a new split is a new row; the latest is the deal's."],
  ["deal_splits.delete", "0394 §3.1 append-only (DB rule): splits are history; 'no split' is a new row with the rep at 100."],
  ["deal_rep_moves.insert", "0457: written only by rss_move_deal (SECURITY DEFINER), which checks admin + tree + MFA itself; no client insert."],
  ["deal_rep_moves.update", "0457 §3.1 append-only (DB rule): a move is history; moving again is a new row."],
  ["deal_rep_moves.delete", "0457 §3.1 append-only (DB rule): a move is history; ids only, so erasure has nothing to remove."],
  ["call_share_links.select", "0399 read by the server only after its own check (the call's rep or an admin; the public route by token hash)."],
  ["call_share_links.insert", "0399 written only by the share-links route (service role) after its checks (switch on, rep or admin, not hidden)."],
  ["call_share_links.update", "0399 revoke only, by the route (service role); the guard refuses any other change."],
  ["call_share_links.delete", "0399 §3.1 append-only (DB rule)."],
  ["call_share_views.select", "0399 read by the share-links route (service role) for the call's rep or an admin."],
  ["call_share_views.insert", "0399 written only by the public share route (service role) on an open."],
  ["call_share_views.update", "0399 §3.1 append-only (DB rule)."],
  ["call_share_views.delete", "0399 §3.1 append-only (DB rule)."],
  ["score_visibility_settings.insert", "0401 written only by the score-visibility route (service role) after its company-admin check."],
  ["score_visibility_settings.update", "0401 §3.1 append-only (DB rule): a change is a new row; the latest is in force."],
  ["score_visibility_settings.delete", "0401 §3.1 append-only (DB rule)."],
  ["company_redaction_settings.select", "0404 read by the server only (the transcript writers and the settings route, service role)."],
  ["company_redaction_settings.insert", "0404 written only by the settings route (service role) after its company-admin check."],
  ["company_redaction_settings.update", "0404 §3.1 append-only (DB rule): a change is a new row."],
  ["company_redaction_settings.delete", "0404 §3.1 append-only (DB rule)."],
  ["company_redaction_terms.select", "0474 read by the server only (the transcript writers and the settings route, service role); the route shows the list to company admins only — it can itself be what a company keeps out of sight."],
  ["company_redaction_terms.insert", "0474 written only by the settings route (service role) after its company-admin check and parseRedactionTerms."],
  ["company_redaction_terms.update", "0474 §3.1 append-only (DB rule): a change is a new row; the latest is in force."],
  ["company_redaction_terms.delete", "0474 §3.1 append-only (DB rule)."],
  ["deal_warning_limits.update", "0407 §3.1 append-only (DB rule): a change is a new row."],
  ["deal_warning_limits.delete", "0407 §3.1 append-only (DB rule)."],
  ["call_feedback_marks.update", "0415 §3.1 append-only (DB rule): taking a mark back is a new row (withdrawn = true)."],
  ["call_feedback_marks.delete", "0415 §3.1 append-only (DB rule)."],
  ["element_resources.update", "0416 §3.1 append-only (DB rule): removing a resource is a new row (retired = true)."],
  ["element_resources.delete", "0416 §3.1 append-only (DB rule)."],
  ["call_private_marks.update", "0418 §3.1 append-only (DB rule): making a call visible again is a new row (private = false)."],
  ["call_private_marks.delete", "0418 §3.1 append-only (DB rule)."],
  ["call_objection_reads.insert", "0421: written by the pipeline only (service role, objectionRead.ts); no client writes."],
  ["call_objection_reads.update", "0421 §3.1 append-only (DB rule)."],
  ["call_objection_reads.delete", "0421 §3.1 append-only (DB rule)."],
  ["call_objections.insert", "0421: written by the pipeline only (service role, objectionRead.ts); no client writes."],
  ["call_objections.update", "0421 §3.1 append-only (DB rule)."],
  ["call_objections.delete", "0421 §3.1 append-only (DB rule)."],
  ["coach_documents.insert", "0427: written by the documents route only (service role, after it checked the owner and opened every call as the caller); no client writes."],
  ["coach_documents.update", "0427 §3.1 append-only (DB rule): a document never changes; a revision is a new version row."],
  ["coach_documents.delete", "0427 §3.1 append-only; only legal erasure (rss_erase_sessions, §3.1.1) may delete — the rule yields to rss.erasure."],
  ["coach_document_versions.insert", "0427: written by the documents route only (service role, after the owner check and the AI rewrite); no client writes."],
  ["coach_document_versions.update", "0427 §3.1 append-only (DB rule)."],
  ["coach_document_versions.delete", "0427 §3.1 append-only; only legal erasure (rss_erase_sessions, §3.1.1) may delete — the rule yields to rss.erasure."],
  ["training_lesson_listens.insert", "0428: written by the course listen route only (service role, after it checked the rep's own assignment, the current must-listen lesson and the library item); no client writes."],
  ["training_lesson_listens.update", "0428 §3.1 append-only (DB rule)."],
  ["training_quiz_keys.insert", "0473: written by /api/coach/remote/courses only (managers, service role, right after the version's steps); a trigger checks the key fits its quiz. Read by managers only — a rep never sees the answers."],
  ["training_quiz_keys.update", "0473 §3.1 append-only (DB rule): a changed key is a new course version's key."],
  ["training_quiz_keys.delete", "0473 §3.1 append-only (DB rule); manager-written training, no call or customer words."],
  ["training_quiz_attempts.insert", "0473: written by the course quiz route only (service role) from its OWN grade, after checking the assignment is the caller's; a client insert would let a rep post a pass."],
  ["training_quiz_attempts.update", "0473 §3.1 append-only (DB rule): every try is kept."],
  ["training_quiz_attempts.delete", "0473 §3.1 append-only (DB rule); choice numbers only, no call or customer words."],
  ["training_lesson_listens.delete", "0428 §3.1 append-only (DB rule); holds ids and a length only — no call words, so erasure doesn't touch it."],
  ["theme_analyses.insert", "0424: written by the Theme Spotter route only (service role, after the caller's own reads); no client writes."],
  ["theme_analyses.update", "0424 §3.1 append-only (DB rule)."],
  ["theme_analyses.delete", "0424 §3.1 append-only (DB rule)."],
  ["theme_analysis_results.insert", "0424: written by the Theme Spotter route only (service role, after the AI read); no client writes."],
  ["theme_analysis_results.update", "0424 §3.1 append-only (DB rule)."],
  ["theme_analysis_results.delete", "0424 §3.1 append-only; only legal erasure (rss_erase_sessions, §3.1.1) may delete — the rule yields to rss.erasure."],
  ["account_briefs.insert", "0409 written only by the account-brief route (service role) after the caller's own client opened the account and its calls."],
  ["account_briefs.update", "0409 §3.1 append-only (DB rule; yields only to erasure, 0285's pattern)."],
  ["account_briefs.delete", "0409 §3.1 append-only (DB rule; yields only to erasure)."],
  ["account_list_views.update", "0410 §3.1 append-only (DB rule): a change is a new row, the latest per name wins."],
  ["account_list_views.delete", "0410 §3.1 append-only (DB rule): a 'removed' row takes a tab off."],
  ["webhook_send_claims.select", "0384 the webhook sender's claim, read by nobody through the API (service role only)."],
  ["webhook_send_claims.insert", "0384 written only by the webhook send cron (service role): the claim before a send."],
  ["webhook_send_claims.update", "0384 §3.1 append-only (DB rule)."],
  ["webhook_send_claims.delete", "0384 §3.1 append-only (DB rule)."],
  ["dial_step_claims.select", "0554 a dialed call's paid-step claim, read by nobody through the API (service role only)."],
  ["dial_step_claims.insert", "0554 written only by the ring route and the Telnyx webhook (service role): one ring, one connect per call."],
  ["dial_step_claims.update", "0554 §3.1 append-only (DB rule)."],
  ["dial_step_claims.delete", "0554 §3.1 append-only (DB rule)."],
  ["once_claims.select", "0567 a once-only write's claim, read by nobody through the API (service role only)."],
  ["once_claims.insert", "0567 written only by the checklist review and callback task routes, the weekly rep digest, the public API upload (0591), hide phrases (0593), the meeting review while it runs and a call access grant (0594), all service role, before the task, the email, the call or the paid run is made."],
  ["once_claims.update", "0567 a claim is never changed (DB rule)."],
  ["once_claims.delete", "0567 only the route or job that claimed it releases it (service role), when it made or sent nothing, so it can be tried again."],
  ["smart_tracker_scans.insert", "0561 written only by scanSmartTrackers (service role): a client row would mark a call read that was not."],
  ["smart_tracker_scans.update", "0561 §3.1 append-only (DB rule): the newest row wins, so a correction is a new row."],
  ["smart_tracker_scans.delete", "0561 §3.1 append-only (DB rule)."],
  ["deal_warning_snapshots.insert", "0382 written only by the nightly revenue job (service role, revenue/daily.ts): no person can write a warning (revenue plan 03-DATA-MODEL)."],
  ["deal_warning_snapshots.update", "0382 §3.1 append-only (DB rule)."],
  ["deal_warning_snapshots.delete", "0382 §3.1 append-only (DB rule)."],
  ["api_keys.insert", "0378 no insert policy on purpose: keys are made only by /api/coach/remote/settings/api-keys with the service role after its company-admin check, pinned to the admin's company; only the hash is stored."],
  ["api_keys.update", "0378 no update policy on purpose: revoking (the one change its guard trigger allows) goes through the same admin route."],
  ["api_keys.delete", "0378 a key is never deleted (DB rule); revoked keys stay on the record."],
  ["api_usage.insert", "0378 written only by the public API itself (service role, recordApiUsage) for the key that made the request."],
  ["api_usage.update", "0378 §3.1 append-only (DB rule)."],
  ["api_usage.delete", "0378 §3.1 append-only (DB rule)."],
  ["engage_flows.delete", "0377 a flow is never deleted (DB rule); retiring it (retired_at, the one change its guard allows) is the end of its life."],
  ["engage_enrolments.update", "0377 §3.1 append-only (DB rule): an enrolment's state is the replay of its activities."],
  ["engage_enrolments.delete", "0377 §3.1 append-only (DB rule): removing a person from a flow is a 'remove' activity."],
  ["engage_activities.update", "0377 §3.1 append-only (DB rule, erasure-aware like 0285)."],
  ["engage_activities.delete", "0377 §3.1 append-only except legal erasure (which blanks a note, keeping the row)."],
  ["engage_flow_shares.update", "0436 §3.1 append-only (DB rule): the latest row per flow and teammate wins; stopping sharing is a new row."],
  ["engage_flow_shares.delete", "0436 §3.1 append-only (DB rule): no customer data, so erasure has nothing to remove."],
  ["deal_activities.insert", "0438: only the public API writes (service role, pinned to the key's company) — absence as enforcement."],
  ["deal_activities.update", "0438 §3.1 append-only (DB rule)."],
  ["deal_activities.delete", "0438 §3.1 append-only (DB rule): facts only, no customer words, so erasure has nothing to remove."],
  ["tracker_hit_reviews.update", "0483 §3.1 append-only (DB rule): a changed mind is a new row."],
  ["tracker_hit_reviews.delete", "0483 §3.1 append-only (DB rule): facts only, no words, so erasure has nothing to remove."],
  ["topic_titles.update", "0484 §3.1 append-only (DB rule): a new title or a revert is a new row."],
  ["topic_titles.delete", "0484 §3.1 append-only (DB rule): topic labels, never a customer's words."],
  ["deal_step_decisions.update", "0444 §3.1 append-only (DB rule): a decision is changed by appending a newer one (reopened), never by editing."],
  ["deal_step_decisions.delete", "0444 §3.1 append-only (DB rule): only a step's position and who decided, no text, so erasure has nothing to remove."],
  ["forecast_submissions.update", "0376 §3.1 append-only (DB rule): every submission is kept; the latest is the forecast and the earlier ones are its snapshots."],
  ["forecast_submissions.delete", "0376 §3.1 append-only (DB rule): accuracy is measured from the kept submissions."],
  ["forecast_targets.update", "0376 §3.1 append-only (DB rule): a new target is a new row; the latest wins."],
  ["forecast_targets.delete", "0376 §3.1 append-only (DB rule)."],
  ["deal_briefs.insert", "0374 no insert policy on purpose: written only by /api/coach/remote/prospects/[pid]/brief with the service role, after the caller's own client opened the deal and its calls; company from that deal row."],
  ["deal_briefs.update", "0374 §3.1 append-only (DB rule, erasure-aware like 0285): a stale brief is replaced by a new row for the new basis."],
  ["deal_briefs.delete", "0374 §3.1 append-only except legal erasure (rss_erase_sessions / rss_erase_prospects)."],
  ["deal_playbooks.update", "0373 §3.1 append-only (DB rule): a change of playbook is a new row; the latest is the company's."],
  ["deal_playbooks.delete", "0373 §3.1 append-only (DB rule); notes name the playbook row they were written against."],
  ["deal_element_notes.update", "0373 §3.1 append-only (DB rule, erasure-aware like 0285): the current note is the replay of its rows."],
  ["deal_element_notes.delete", "0373 §3.1 append-only except legal erasure (which blanks the text and keeps the row)."],
  ["deal_stage_lists.update", "0371 §3.1 append-only (DB rule): a change is a new list row; the latest is the list."],
  ["deal_stage_lists.delete", "0371 §3.1 append-only (DB rule); the history of stage lists stays."],
  ["onboarding_step_lists.update", "0541 §3.1 append-only (DB rule): a change is a new list row; the latest is the list."],
  ["onboarding_step_lists.delete", "0541 §3.1 append-only (DB rule); the history of onboarding step lists stays."],
  ["account_onboarding_events.update", "0541 §3.1 append-only (DB rule): a step marked or unmarked is a new row; the latest per step is its state."],
  ["account_onboarding_events.delete", "0541 §3.1 append-only (DB rule); who marked which step, and when, stays on record."],
  ["deal_category_lists.update", "0462 §3.1 append-only (DB rule): a change is a new list row; the latest is the list."],
  ["deal_category_lists.delete", "0462 §3.1 append-only (DB rule); the history of category lists stays."],
  ["subject_notes.update", "0464 §3.1 append-only (DB rule): a note is never edited; only erasure (rss.erasure) blanks its text."],
  ["subject_notes.delete", "0464 §3.1 append-only (DB rule): a note is taken off by a 'remove' row, never deleted."],
  ["feature_requests.update", "0488 §3.1 append-only (DB rule): a request is never edited; only erasure (rss.erasure) blanks its title."],
  ["engage_booking_links.update", "0489 §3.1 append-only (DB rule): a new row sets or clears the link; none is edited."],
  ["engage_booking_links.delete", "0489 §3.1 append-only (DB rule): a link is cleared by a row with no url, never deleted."],
  ["feature_requests.delete", "0488 §3.1 append-only (DB rule): a request is never deleted; erasure blanks it in place."],
  ["deal_ai_field_sets.update", "0470 §3.1 append-only (DB rule): a company's AI field list changes by a new row; the latest is current."],
  ["deal_ai_field_sets.delete", "0470 §3.1 append-only (DB rule): an older list stays on record."],
  ["deal_ai_field_values.update", "0470 §3.1 append-only (DB rule, erasure-aware like 0373): the current value is the replay of its rows."],
  ["deal_ai_field_values.delete", "0470 §3.1 append-only except legal erasure (which blanks the words and keeps the row)."],
  ["email_templates.update", "0466 §3.1 append-only (DB rule): a template is never edited in place; each change is a new version row."],
  ["email_templates.delete", "0466 §3.1 append-only (DB rule): a template is taken off by a removed row, never deleted."],
  ["deal_board_views.update", "0371 §3.1 append-only (DB rule): the latest row per person and name wins; removed=true takes one off."],
  ["deal_board_views.delete", "0371 §3.1 append-only (DB rule)."],
  ["accounts.insert", "0370 no insert policy on purpose: accounts are made only by rss_account_find_or_create (service role, after the route's auth; company and actor pinned to the caller) so a key is never duplicated."],
  ["accounts.update", "0370 §3.1 append-only (DB rule, erasure-aware like 0285); a name is an account_events row."],
  ["accounts.delete", "0370 §3.1 append-only except legal erasure (DB rule, erasure-aware like 0285)."],
  ["account_events.insert", "0370 no insert policy on purpose: names are written only by rss_account_find_or_create / rss_account_rename under the account-key lock, after the route checks the caller can see the account."],
  ["account_events.update", "0370 §3.1 append-only (DB rule, erasure-aware like 0285)."],
  ["account_events.delete", "0370 §3.1 append-only except legal erasure (rss_erase_sessions / rss_erase_contacts)."],
  ["contacts.update", "0370 §3.1 append-only (DB rule, erasure-aware like 0285); facts are contact_events rows."],
  ["contacts.delete", "0370 §3.1 append-only except legal erasure (DB rule, erasure-aware like 0285)."],
  ["contact_events.update", "0370 §3.1 append-only (DB rule, erasure-aware like 0285)."],
  ["contact_events.delete", "0370 §3.1 append-only except legal erasure (rss_erase_sessions / rss_erase_contacts)."],
  ["deal_contacts.update", "0370 §3.1 append-only: the latest row per deal and contact wins; 'removed' takes a contact off (DB rule)."],
  ["deal_contacts.delete", "0370 §3.1 append-only except legal erasure (DB rule, erasure-aware like 0285)."],
  ["call_contacts.update", "0370 §3.1 append-only: the latest row per call and contact wins; linked=false takes one off (DB rule)."],
  ["call_contacts.delete", "0370 §3.1 append-only except legal erasure (DB rule, erasure-aware like 0285)."],
  ["call_speaker_names.insert", "0343 written only by /api/coach/remote/[id]/speaker-names after getSession through the caller's client and a rep-or-manager-in-tree check; company-pinned."],
  ["call_speaker_names.update", "0343 §3.1 append-only (DB rule, erasure-aware like 0285)."],
  ["call_speaker_names.delete", "0343 §3.1 append-only except legal erasure (DB rule, erasure-aware like 0285)."],
  ["library_folder_events.insert", "0346 written only by /api/coach/remote/library after its owner-or-manager check on a company-pinned folder."],
  ["library_folder_events.update", "0346 §3.1 append-only (DB rule too)."],
  ["library_folder_events.delete", "0346 §3.1 append-only (DB rule too)."],
  ["feedback_answer_views.update", "0321 §3.1 append-only: a view is a fact; a later view is a new row (DB rule too)."],
  ["feedback_answer_views.delete", "0321 §3.1 append-only (DB rule too)."],
  ["market_topic_groups.insert", "0319 written only by the topic-groups route's POST after requireSalesCoachManager, company-pinned, members checked against topics on 2+ calls."],
  ["market_topic_groups.update", "0319 §3.1 append-only: an edit is a new group plus a retirement row (DB rule too)."],
  ["market_topic_groups.delete", "0319 §3.1 append-only; ungrouping is a retirement row (DB rule too)."],
  ["market_topic_group_retirements.insert", "0319 written only by the topic-groups route (POST replace / DELETE) after requireSalesCoachManager and a company-pinned group check."],
  ["market_topic_group_retirements.update", "0319 §3.1 append-only (DB rule too)."],
  ["market_topic_group_retirements.delete", "0319 §3.1 append-only (DB rule too)."],
  ["call_notes.update", "0316 §3.1 append-only: a correction is a new note (DB rule too; lifted only during legal erasure, 0285 pattern)."],
  ["call_notes.delete", "0316 §3.1 append-only; only rss_erase_sessions deletes, under rss.erasure (§3.1.1)."],
  ["transcript_line_edits.insert", "0311 written only inside edit_transcript_line (service role), after the route's rep-or-manager-in-tree check; a client insert could forge who corrected a line."],
  ["transcript_line_edits.update", "0311 §3.1 append-only (DB rule too)."],
  ["transcript_line_edits.delete", "0311 §3.1: no app path deletes edit rows; only the coaching_sessions cascade removes them with their call."],
  ["training_attempts.insert", "0282 written by the role-play route from its OWN score after verifying the assignment is the caller's; a client insert would let a rep post any score."],
  ["training_attempts.update", "0282 §3.1 append-only (DB rule too)."],
  ["training_attempts.delete", "0282 §3.1 append-only (DB rule too)."],
  ["audit_log.insert", "0284 written by the server (recordAudit, service role) beside the action it records; a client insert could forge who did what."],
  ["audit_log.update", "0284 append-only: a trigger raises for everyone, service role included."],
  ["audit_log.delete", "0284 append-only: a trigger raises for everyone, service role included."],
  ["company_recording_settings.insert", "0284 written by /api/coach/remote/settings/retention after the company-admin check, with an audit row."],
  ["company_recording_settings.update", "0284 §3.1: a change is a new row; the latest is current (DB rule too)."],
  ["company_recording_settings.delete", "0284 §3.1 (DB rule too); no row means the D14 default (keep 20)."],
  ["company_voice_practice_settings.insert", "0538 written by /api/coach/remote/settings/voice-practice after the company-admin check, with an audit row."],
  ["company_voice_practice_settings.update", "0538 §3.1: a change is a new row; the latest is current (DB rule too)."],
  ["company_voice_practice_settings.delete", "0538 §3.1 (DB rule too); no row means voice practice is off (no minutes decided)."],
  ["company_rep_features.insert", "0497 written by /api/coach/remote/settings/rep-features after the company-admin check, with an audit row."],
  ["company_rep_features.update", "0497 §3.1: a change is a new row; the latest is current (DB rule too)."],
  ["company_rep_features.delete", "0497 §3.1 (DB rule too); no row means nothing hidden is shown to reps."],
  ["library_item_comments.select", "0500 read by /api/coach/remote/library/[itemId]/comments after libraryItemAccess (the item's play rule), company-pinned; no client reads it."],
  ["library_item_comments.insert", "0500 written by the same route after libraryItemAccess, company-pinned, with an audit row."],
  ["library_item_comments.update", "0500 §3.1: a comment is said once (DB rule too; yields only to erasure, §3.1.1)."],
  ["library_item_comments.delete", "0500 §3.1 (DB rule too); erasure deletes through rss_erase_sessions only."],
  ["remote_competitions.insert", "0498 written by /api/coach/remote/competitions after the manager check, reps checked in-company, with an audit row."],
  ["remote_competitions.update", "0498 §3.1: never edited; a wrong one is cancelled (DB rule too)."],
  ["remote_competitions.delete", "0498 §3.1 (DB rule too); a cancel is its own row."],
  ["remote_competition_cancels.insert", "0498 written by /api/coach/remote/competitions/[id]/cancel after the manager check, company-pinned, with an audit row."],
  ["remote_competition_cancels.update", "0498 §3.1 (DB rule too); one cancel per competition."],
  ["remote_competition_cancels.delete", "0498 §3.1 (DB rule too); a cancel is not undone."],
  ["recording_trims.insert", "0284 written by /api/coach/remote/[id]/trim after the manager + tree + not-own-session checks, with an audit row."],
  ["recording_trims.update", "0284 §3.1 append-only (DB rule too); undoing a trim is a recording_trim_restores row."],
  ["recording_trims.delete", "0284 §3.1 append-only (DB rule too)."],
  ["recording_trim_restores.insert", "0284 written by the trim route's restore after the same checks as the trim, with an audit row."],
  ["recording_trim_restores.update", "0284 §3.1 append-only (DB rule too)."],
  ["recording_trim_restores.delete", "0284 §3.1 append-only (DB rule too)."],
  ["erasure_requests.insert", "0284 written by /api/coach/remote/erasure after the company-admin check, with an audit row."],
  ["erasure_requests.update", "0284 §3.1 (DB rule too): completion will be its own row, written by the erasure job."],
  ["erasure_requests.delete", "0284 §3.1 (DB rule too): the request is the record that erasure was asked for."],
  ["erasure_completions.insert", "0285 written only inside rss_erase_sessions (service role, AMD-014), in the same transaction as the erasure it records."],
  ["erasure_completions.update", "0285 append-only (DB rule): the record of an erasure never changes."],
  ["erasure_completions.delete", "0285 append-only (DB rule): the record of an erasure is permanent (AMD-014 condition 4)."],
  ["webhook_endpoints.insert", "0286 written by /api/coach/remote/webhooks after the company-admin check and assertEndpointUrl (https, not a private network), with an audit row."],
  ["webhook_endpoints.update", "0286 only active true→false, by the webhooks route (admin) with an audit row; a guard trigger refuses any other change."],
  ["webhook_endpoints.delete", "0286 DB rule: an endpoint is turned off, never deleted, so its delivery history keeps meaning."],
  ["webhook_deliveries.insert", "0286 written by the enqueue triggers (rss_webhook_enqueue, definer) and the route's test send; a client insert could make the server POST anything anywhere."],
  ["webhook_deliveries.update", "0286 append-only (DB rule): what was sent never changes."],
  ["webhook_deliveries.delete", "0286 append-only (DB rule)."],
  ["webhook_attempts.insert", "0286 written by the sender cron and the route's test send (service role) with the real HTTP result."],
  ["webhook_attempts.update", "0286 append-only (DB rule): each try is its own row."],
  ["webhook_attempts.delete", "0286 append-only (DB rule)."],
  ["recording_comment_mentions.insert", "0293 written by the comment route (service role) after it checks, per person, rss_comment_base_visible — the same rule the comments policy uses."],
  ["recording_comment_mentions.update", "0293 append-only (DB rule)."],
  ["recording_comment_mentions.delete", "0293 append-only (DB rule)."],
  // 0281 RSS Phase 6: follow-through reads, callback→task links, Ask Coach chats.
  ["session_follow_through.insert", "0281 written by runFollowThrough (service role) after validating every quote against its line; a client insert could plant a to-do or an outcome the call never had."],
  ["session_follow_through.update", "0281 §3.1 append-only (DB rule too): one read per transcript version."],
  ["session_follow_through.delete", "0281 §3.1 append-only (DB rule too)."],
  ["callback_tasks.insert", "0281 written by /api/coach/remote/:id/callbacks after the task is created through the caller's client."],
  ["callback_tasks.update", "0281 §3.1 append-only (DB rule too): which callback became which task."],
  // 0303 — Remote Sales Macro Mode (docs/rss/MACRO-MODE-SPEC.md). Every table is append-only (§3.1, DB rules too).
  ["remote_call_briefs.insert", "0303 written by runCallBrief (service role) after checking each item cites a real transcript line; a client insert could plant a key point or next step the call never had."],
  ["remote_call_briefs.update", "0303 §3.1 append-only (DB rule too): one brief per transcript version."],
  ["remote_call_briefs.delete", "0303 §3.1 append-only (DB rule too)."],
  ["remote_checklist_reviews.update", "0303 §3.1 append-only (DB rule too): a re-review is a new row; the latest is current."],
  ["remote_checklist_reviews.delete", "0303 §3.1 append-only (DB rule too)."],
  ["remote_prospects.update", "0303 §3.1: a prospect's facts change by appending remote_prospect_events, never by editing the row."],
  ["remote_prospects.delete", "0303 §3.1 append-only (DB rule too): a lost deal is a stage event, not a deletion."],
  ["remote_prospect_events.update", "0303 §3.1 the pipeline's event log (DB rule too): the current value is derived from the latest event."],
  ["remote_prospect_events.delete", "0303 §3.1 the pipeline's event log (DB rule too)."],
  ["remote_prospect_calls.update", "0303 §3.1 append-only (DB rule too): which call belongs to which prospect."],
  ["remote_prospect_calls.delete", "0303 §3.1 append-only (DB rule too)."],
  ["remote_prospect_tasks.update", "0303 §3.1 append-only (DB rule too): which task is which prospect's to-do; the task's own status lives in tasks."],
  ["remote_prospect_tasks.delete", "0303 §3.1 append-only (DB rule too)."],
  ["remote_followup_drafts.insert", "0303 written by /api/coach/remote/:id/followup (service role) after the caller's own RLS read of the call; drafts are model output, not client input."],
  ["remote_followup_drafts.update", "0303 §3.1 append-only (DB rule too): a new draft is a new row."],
  ["remote_followup_drafts.delete", "0303 §3.1 append-only (DB rule too)."],
  ["remote_day_plans.update", "0303 §3.1 append-only (DB rule too): changing the plan appends; the latest for the day is current."],
  ["remote_day_plans.delete", "0303 §3.1 append-only (DB rule too)."],
  // 0306 — transcription vocabulary (Gong F8.9).
  ["company_stt_vocabulary.insert", "0306 written by /api/coach/remote/settings/vocabulary (service role) after it checks the caller is a company admin and validates every term against the provider's rules; it costs money, so no client may write it."],
  ["company_stt_vocabulary.update", "0306 §3.1 append-only (DB rule too): a change is a new row; the latest is current."],
  ["company_stt_vocabulary.delete", "0306 §3.1 append-only (DB rule too)."],
  ["callback_tasks.delete", "0281 §3.1 append-only (DB rule too)."],
  ["ask_coach_chats.insert", "0281 written by askCoach after every call in it was opened through the caller's client; owner stamped from auth."],
  ["ask_coach_chats.update", "0281 §3.1 append-only (DB rule too)."],
  ["ask_coach_chats.delete", "0281 §3.1 append-only (DB rule too)."],
  ["ask_coach_turns.insert", "0281 written by askCoach (the asker's question and the coach's answer with resolved citations)."],
  ["ask_coach_turns.update", "0281 §3.1 append-only (DB rule too): what the coach said is not rewritten."],
  ["ask_coach_turns.delete", "0281 §3.1 append-only (DB rule too)."],
  // 0280 RSS Phase 5: snippets, library, saved searches — written by routes after their own checks.
  ["snippets.insert", "0280 written by /api/coach/remote/library after getSession proves the caller can open the call; a client insert could clip a call they cannot see."],
  ["snippets.update", "0280 §3.1 never edited (DB rule too): a different cut is a new snippet."],
  ["snippets.delete", "0280 §3.1 (DB rule too): a snippet in a library is evidence of what was shared."],
  ["library_folders.insert", "0280 written by the library route; company folders only by a manager, owner stamped from auth."],
  ["library_folders.update", "0280 §3.1 (DB rule too): a folder's name is what its items were filed under."],
  ["library_folders.delete", "0280 §3.1 (DB rule too): items reference their folder."],
  ["library_items.insert", "0280 written by the library route; company items only by a manager; peer playback is gated by the rep's consent (shareState over 0260) at read time."],
  ["library_items.update", "0280 §3.1 (DB rule too): an item is a fact about who put what in front of the team."],
  ["library_items.delete", "0280 §3.1 (DB rule too): taking an item out is a row in library_item_removals."],
  ["library_item_removals.insert", "0280 written by the library route after checking the remover added it, owns the folder, or manages the rep."],
  ["library_item_removals.update", "0280 §3.1 append-only (DB rule too)."],
  ["library_item_removals.delete", "0280 §3.1 append-only (DB rule too): deleting a removal would silently restore an item."],
  ["saved_searches.insert", "0280 written by /api/coach/remote/saved-searches, owner and company stamped from auth."],
  ["saved_searches.update", "0280 only the route stamps removed_at once; a trigger forbids every other change."],
  ["saved_searches.delete", "0280 removal is removed_at (DB rule forbids delete)."],
  // 0278 RSS Phase 4: feedback requests + listen events, written by routes after their own checks.
  ["feedback_requests.insert", "0278 written by /api/coach/remote/:id/feedback-request (service role) after checking the caller owns the session; a client insert could file a request in another rep's name."],
  ["feedback_requests.update", "0278 §3.1 append-only (DB rule too): a request is a fact; open/closed is derived from later manager actions."],
  ["feedback_requests.delete", "0278 §3.1 append-only (DB rule too): deleting a request would hide that a rep asked and was not answered."],
  ["listen_events.insert", "0278 written by /api/coach/remote/:id/listen (service role) after the caller's own client proves they can see the session; a client insert could fabricate a manager's listening."],
  ["listen_events.update", "0278 §3.1 append-only (DB rule too): a listen range is what was played."],
  ["listen_events.delete", "0278 §3.1 append-only (DB rule too)."],
  // 0277 RSS Phase 2: interaction stats per transcript version, computed by the pipeline.
  ["session_interaction_stats.insert", "0277 computed by interactionStats.ts with the service role when a transcript lands; a client insert would let a rep write their own stats."],
  ["session_interaction_stats.update", "0277 §3.1 append-only (DB rule too): a row is what one transcript version measured."],
  ["session_interaction_stats.delete", "0277 §3.1 append-only (DB rule too)."],
  // 0276 RSS Phase 3: keyword trackers + hits.
  ["keyword_trackers.insert", "0276 written by /api/coach/remote/trackers after requireSalesCoachManager (service role), stamping created_by; a client insert would let a rep define what their calls are listened for."],
  ["keyword_trackers.update", "0276 only the manager route deactivates (active true→false); a trigger forbids changing words, so past hits keep their meaning."],
  ["keyword_trackers.delete", "0276 deactivate, never delete (DB rule too): deleting a tracker would orphan the hits that name it."],
  ["tracker_hits.insert", "0276 written by trackerScan (service role) when a transcript lands; a client insert would fabricate a mention."],
  ["tracker_hits.update", "0276 §3.1 append-only (DB rule too): a hit quotes what was said."],
  ["tracker_hits.delete", "0276 §3.1 append-only (DB rule too): deleting a hit would hide a disclosure miss or a competitor mention."],
  // 0275 RSS Phase 1: session_failures — the closed reason list, written by the pipeline.
  ["session_failures.insert", "0275 written by the pipeline with the service role (recordSessionFailure); a client insert would let a rep mark their own session as unscorable."],
  ["session_failures.update", "0275 §3.1 append-only (DB rule too): a recorded failure is history."],
  ["session_failures.delete", "0275 §3.1 append-only (DB rule too): deleting a failure would hide why a session was never scored."],
  // 0272 RSS Phase 0 (docs/rss): score provenance + archive, login attempts, AI cost ledger.
  ["pitch_score_provenance.insert", "0272 written only by the scorer with the service role; a client insert would let a rep claim a score was a manager re-score, or forge the model behind it."],
  ["pitch_score_provenance.update", "0272 only the scorer (service role) replaces it, on a manager re-score, after pitch_score_archive has copied the previous row; a client update would rewrite how a score was made."],
  ["pitch_score_provenance.delete", "0272 cascades with its pitch_scores row only; no direct delete."],
  ["pitch_score_archive.insert", "0272 written by the re-score path (service role) before it replaces a score; a client insert could plant a fake 'previous version'."],
  ["pitch_score_archive.update", "0272 §3.1 append-only (DB rule too): the archive is the history a re-score must not destroy."],
  ["pitch_score_archive.delete", "0272 §3.1 append-only (DB rule too)."],
  ["login_attempts.select", "0272 no tenant reads sign-in attempts — they hold other people's emails and IPs; only the server sign-in route (service role)."],
  ["login_attempts.insert", "0272 written only by the server sign-in route; a client insert could lock someone else out once D4 sets numbers."],
  ["login_attempts.update", "0272 a log of attempts; never edited."],
  ["login_attempts.delete", "0272 a client delete would erase failed attempts and defeat lockout."],
  ["ai_usage.select", "0272 AI cost is ELOSTATE's operating data, not the tenant's; vendor back office via service role only."],
  ["ai_usage.insert", "0272 written at the LLM chokepoint with the service role; a client insert would falsify cost."],
  ["ai_usage.update", "0272 a ledger; never edited."],
  ["ai_usage.delete", "0272 a ledger; never deleted by a tenant."],
  ["ai_prices.select", "0272 vendor pricing; not shown to tenants."],
  ["ai_prices.insert", "0272 entered by an ELOSTATE admin through the vendor back office (service role)."],
  ["ai_prices.update", "0272 a price change is a new effective_from row, not an edit."],
  ["ai_prices.delete", "0272 deleting a price would make past costs unexplainable."],
  // 0255 overrides: SELECT has a policy (the rep whose score it is, or a manager) and that is the
  // point — an override the rep cannot read is a silent correction. The write side is closed:
  ["pitch_score_overrides.insert", "0255 written ONLY by apply_pitch_score_override (DEFINER RPC), which recomputes the total in the same transaction; a client insert would log a correction that never moved a score."],
  ["pitch_score_overrides.update", "0255 append-only (§3.1) — a second override of the same item supersedes the first by being later, and both stay on the record. 'The change is logged' is only true if the log cannot be rewritten."],
  ["pitch_score_overrides.delete", "0255 append-only — a deletable override log lets a manager change a score and then remove the evidence that they did."],

  ["rep_daily_sales_goal.delete", "0247 goals are manager-set/updated, never deleted — no delete workflow; a stale goal is overwritten."],
  ["rep_day_target.update", "0247 the day target is FROZEN by design (a target that moves during the day rewards stopping) — insert-only, never updated."],
  ["rep_day_target.delete", "0247 the frozen day target is a per-day record read by the rep + manager; no user delete workflow (a new day writes a new row)."],
  ["rep_day_goal_choices.update", "0455 append-only (§3.1): a rep's change of mind is a new row and the latest for the day wins; a no-update rule backs it (sql-harness claim 9)."],
  ["rep_day_goal_choices.delete", "0455 append-only (§3.1): every goal a rep chose stays on the record for managers; a no-delete rule backs it (sql-harness claim 9)."],

  // 0214 founder-monitoring audit trail — written ONLY by the service-role monitoring API (bypasses RLS);
  // append-only. Each absence is the control: a client that could write here could forge or erase a
  // monitoring record. Reads are is_vendor_super_admin()-gated (TENANT_PIN_EXEMPT above).
  ["vendor_monitoring_access_log.insert", "0214 service-role monitoring API is the only writer; a client insert could forge a monitoring record."],
  ["vendor_monitoring_access_log.update", "0214 append-only audit — a monitoring access either happened or it did not; no user may rewrite it."],
  ["vendor_monitoring_access_log.delete", "0214 append-only audit — the founders must not be able to erase their own monitoring trail."],

  // 0215 Macro Mode (Door Log + Report Card). Each absence is a control, not an oversight.
  //   door_knocks: an append-only KPI log — a knock is an immutable field event. A rep corrects a mistake by
  //     logging another knock, never by rewriting or deleting one (that would falsify their own doors-knocked
  //     count, which IS the KPI's source of truth). Insert + select are policy-covered; update/delete denied.
  ["door_knocks.update", "0215 append-only KPI log — a knock is an immutable field event; correct by logging a new one."],
  ["door_knocks.delete", "0215 append-only KPI log — deleting a knock falsifies the doors-knocked count (the rep's own work record)."],
  //   door_knock_undos (0267): "logging another knock" above never corrected a mis-tapped Sold — there is no
  //     negative knock. The correction is an APPENDED undo row; counts read door_knocks_live (knocks minus
  //     undos). The undo is itself a fact: insert + select are policy-covered, update/delete denied.
  ["door_knock_undos.update", "0267 an undo is an appended fact about a knock; rewriting it would silently re-count or un-count a door."],
  ["door_knock_undos.delete", "0267 deleting an undo would restore a knock the rep took back, without a record that it happened."],
  //   pitches: retained — audio bytes are purged by the recording-purge-cron, not by deleting the row. A rep
  //     must not delete a pitch to hide a bad call from their manager (Q4 = rep + manager). Insert/select/
  //     update-own-name are policy-covered; delete denied.
  ["pitches.delete", "0215 pitches are retained (audio purged by cron, not row-delete); a rep must not erase a pitch from the manager view."],
  //   pitch_transcripts / pitch_analyses / rep_pattern_summaries: SERVICE-ROLE written ONLY (the pipeline
  //     worker bypasses RLS, spec 3.2). Select is policy-covered (rep + manager). A client that
  //     could write could forge or erase the AI record of a rep's own performance.
  ["pitch_transcripts.insert", "0215 service-role pipeline worker only; a client insert could forge a transcript."],
  ["pitch_transcripts.update", "0215 append-only; a client update could alter the recorded transcript."],
  ["pitch_transcripts.delete", "0215 append-only; a client delete could erase the transcript of a call."],
  ["pitch_analyses.insert", "0215 service-role analyze worker only; a client insert could forge an analysis."],
  ["pitch_analyses.update", "0215 append-only; a client update could rewrite the AI's analysis."],
  ["pitch_analyses.delete", "0215 append-only; a client delete could erase an unfavorable analysis."],
  ["rep_pattern_summaries.insert", "0215 service-role rollup worker only; a client insert could forge a pattern summary."],
  ["rep_pattern_summaries.update", "0215 append-only; a client update could rewrite the macro pattern summary."],
  ["rep_pattern_summaries.delete", "0215 append-only; a client delete could erase an unfavorable summary."],

  ["fin_report_deliveries.insert", "0172 write path is the DEFINER RPC only; a client insert could forge a 'sent'."],
  ["fin_report_deliveries.update", "0172 append-only (RULE) — a run either happened or it did not."],
  ["fin_report_deliveries.delete", "0172 append-only (RULE) — the worker must not erase a failure it caused."],

  // 0192 care_visitor_presence — ephemeral anonymous visitor presence for the C.A.R.E Live Monitor. RLS
  // is ENABLED with NO policies BY DESIGN: every access is via the service-role client (touchVisitorPresence
  // writes, fetchLiveVisitors reads/purges — src/lib/data/care.ts), which bypasses RLS; tenant isolation is
  // enforced in code by company_id. Denying all direct authed/anon access is defense-in-depth for a table
  // that never needs direct end-user access (A23). Not §3.1 domain data — transient operational state, same
  // class as care_agent_state. (The absence of policies is the control, not an oversight.)
  ["care_visitor_presence.select", "0192 service-role-only Live Monitor read; tenant-scoped in code by company_id."],
  ["care_visitor_presence.insert", "0192 service-role-only widget presence write; row carries company_id."],
  ["care_visitor_presence.update", "0192 service-role-only upsert (onConflict company_id,visitor_id)."],
  ["care_visitor_presence.delete", "0192 service-role-only opportunistic purge of stale rows; scoped by company_id."],

  // 0197 pilot_codes — single-use pilot access codes. RLS ENABLED with NO policies BY DESIGN: the table is
  // reachable ONLY through the two SECURITY DEFINER functions (pilot_code_status read, redeem_pilot_code
  // write) and the service role. A member must never enumerate or mutate codes directly — that would let
  // someone read an unused code (free account) or clear a redeemed flag (re-use). The absence of policies is
  // the control (A23 — authz-bearing rows DB-frozen against direct end-user access), not an oversight.
  ["pilot_codes.select", "0197 SECURITY DEFINER pilot_code_status() only; direct read would leak unused codes."],
  ["pilot_codes.insert", "0197 seeded by the operator (service role) only; a client insert could mint free access."],
  ["pilot_codes.update", "0197 redeem_pilot_code() (DEFINER) marks single-use; a client update could un-redeem a code."],
  ["pilot_codes.delete", "0197 redemption history is the record of who onboarded; never client-deletable."],
  // 0312 security_reports / security_report_events — the public vulnerability-disclosure inbox. SEALED BY DESIGN (no
  // policies): a report never belongs to a customer company; the public route inserts and the vendor inbox reads, both
  // with the service role (requireVendorAdmin on the inbox).
  ["security_reports.select", "0312 read only by /api/admin/security-reports (vendor admins, service role); a client read would expose every report to any user."],
  ["security_reports.insert", "0312 written only by /api/security-report (rate-limited, service role); a direct client insert would skip its limits."],
  ["security_reports.update", "0312 §3.1 a report is never edited (DB rule too)."],
  ["security_reports.delete", "0312 §3.1 append-only (DB rule too)."],
  ["security_report_events.select", "0312 read only by the vendor inbox (service role)."],
  ["security_report_events.insert", "0312 written only by the vendor inbox's PUT after requireVendorAdmin."],
  ["security_report_events.update", "0312 §3.1 append-only (DB rule too)."],
  ["security_report_events.delete", "0312 §3.1 append-only (DB rule too)."],

  // 0213 coaching_retranscribe_cache — a CACHE of the /retranscribe diarization result (avoids a duplicate STT
  // charge on reload / 2nd tab / auto-fire). RLS ENABLED with NO policies BY DESIGN: every access is via the
  // retranscribe route's admin (service-role) client, which authorizes owner-or-manager (INV19) and scopes by
  // company_id in code. A member must never read the cache (it holds call content) or write it (a forged
  // diarization) directly. Not append-only — it is REPLACED on a forced re-diarize and DELETED when a new
  // recording is uploaded, so update/delete are legitimate service-role operations, not an append-only gap.
  ["coaching_retranscribe_cache.select", "0213 service-role-only cache read via the retranscribe route (owner-or-manager gated in code, company_id-scoped); a direct member read would leak call content."],
  ["coaching_retranscribe_cache.insert", "0213 service-role-only cache write by the retranscribe route after STT; a client insert could forge a diarization."],
  ["coaching_retranscribe_cache.update", "0213 service-role-only cache refresh (upsert on session_id) by the retranscribe route on a forced re-diarize."],
  ["coaching_retranscribe_cache.delete", "0213 service-role / FK-cascade only (removed when the session is deleted); a stale cache self-invalidates via the audio_asset_url compare, so no member delete path is needed."],

  // 0242 agent_point_ledger — the gamification points ledger. RLS ENABLED; a SELECT policy grants the owner (and
  // a company manager) read, but there is NO client write policy BY DESIGN. It is APPEND-ONLY: bankSessionPoints
  // writes it through the service role, and migration 0242 installs a RAISING trigger that blocks UPDATE/DELETE
  // even for the service role (mirrors fin_entries_immutable). SUM(points) is the truth — a client insert could
  // forge points; a mutation could rewrite history. The absence of write policies is the control (§3.1 / §2.2).
  ["agent_point_ledger.insert", "0242 service-role-only bank via bankSessionPoints; a client insert could forge points."],
  ["agent_point_ledger.update", "0242 append-only (0242 raising trigger blocks it); SUM(points) is the truth, never edited."],
  ["agent_point_ledger.delete", "0242 append-only ledger; a bank is permanent (corrections are new rows), never client-deletable."],

  // 0242 manager_notifications — strong-session / deal-closed alerts to a company manager. RLS ENABLED; a SELECT
  // policy scopes reads to recipient_id = the caller, but NO client write policy BY DESIGN. Inserts are written by
  // notify.ts through the service role; mark-read UPDATE runs service-role in the notifications route, PINNED to
  // recipient_id = the caller. A member must never mint a notification or mark another's as read directly.
  ["manager_notifications.insert", "0242 service-role-only insert by notify.ts (strong session / deal closed); a client insert could forge an alert."],
  ["manager_notifications.update", "0242 mark-read is service-role in the notifications route, pinned to recipient_id = caller; no direct client update path."],
  ["manager_notifications.delete", "0242 not client-deletable; notifications age out / FK-cascade only."],

  // 0244 gamification_calibration — a manager's BLIND hand-scores for calibration. RLS ENABLED; a SELECT policy
  // grants company managers read, but NO client write policy BY DESIGN. Writes go through the calibration route's
  // service-role client AFTER an auth + manager check; a re-score is a NEW row (append-only), so update/delete are
  // not needed. A member must never write a calibration score directly.
  ["gamification_calibration.insert", "0244 service-role-only insert by the calibration route after a manager check; a client insert could forge a blind score."],
  ["gamification_calibration.update", "0244 append-only (a re-score is a new row per the unique index); never mutated in place."],
  ["gamification_calibration.delete", "0244 the calibration record is the honesty audit trail; never client-deletable."],

  ["events.update", "§3.1 events are immutable historical record."],
  ["events.delete", "§3.1 events are immutable; cascades via FK only."],
  ["signals.update", "§3.1 signals are immutable derived facts."],
  // signals.delete — DROPPED from allowlist intentionally. The cascade
  // from companies → signals must be permitted at policy-level too on
  // Supabase, because the cascade runs under the calling auth context
  // when invoked via PostgREST. Added via migration 0017.

  // §3.1 chat — messages are append-only; only kind/system rows are
  // ever inserted by triggers, never updated. Pin-on-message updates
  // the pin row, not the message.
  [
    "chat_messages.update",
    "§3.1 messages are append-only; edits are out of scope.",
  ],
  [
    "chat_messages.delete",
    "§3.1 messages are immutable; soft-delete via topic close instead.",
  ],

  // Decision dialogues + resolutions — same §3.1 principle. The
  // dialogues record HOW a decision was made; the resolution records
  // the outcome and whether it held.
  ["decision_dialogues.update", "§3.1 decision dialogues are append-only."],
  ["decision_dialogues.delete", "§3.1 decision dialogues are append-only."],

  // 0193 care_knowledge_documents (ACMS) — per-tenant client-uploaded KNOWLEDGE, append-only by
  // design (§3.1). "Current knowledge" = the latest version per company; a business turns knowledge
  // off by APPENDING a status='retracted' version, never by editing or deleting a row. The absence of
  // UPDATE/DELETE policies is the control (end users cannot mutate the record), backed defense-in-depth
  // by the check_care_knowledge_immutability trigger (0193) which freezes the content columns while
  // permitting created_by->NULL so GDPR user-erasure is never blocked. Same class as events/signals.
  ["care_knowledge_documents.update", "§3.1 0193 ACMS knowledge is append-only — retract = append a new version, never edit."],
  ["care_knowledge_documents.delete", "§3.1 0193 ACMS knowledge is immutable record; retract via a status='retracted' version, never delete."],

  // 0194 care_rcd_* (Raw Conversation Data) — extension-captured third-party conversations + media.
  // SELECT is tenant-scoped (the app renders it). WRITES are service-role only: the extension ingest
  // route scopes by the authed agent's company_id in code (same as care_visitor_presence 0192). Content
  // is immutable (§3.1 triggers freeze it — a captured record is never edited). The ONLY delete path is a
  // service-role retention purge by captured_at, never app-level. Each absence is the control, not an
  // oversight — same class as care_visitor_presence.
  ["care_rcd_conversations.insert", "0194 service-role ingest only; row carries company_id (agent-scoped in code)."],
  ["care_rcd_conversations.update", "§3.1 0194 captured record — immutable (trigger); no app edit."],
  ["care_rcd_conversations.delete", "0194 delete only via service-role retention purge by captured_at, never app."],
  ["care_rcd_messages.insert", "0194 service-role ingest only; row carries company_id."],
  ["care_rcd_messages.update", "§3.1 0194 captured message — immutable (trigger)."],
  ["care_rcd_messages.delete", "0194 delete only via service-role retention purge / conversation cascade."],
  ["care_rcd_media.insert", "0194 service-role ingest only; row carries company_id."],
  ["care_rcd_media.update", "§3.1 0194 captured media record — immutable (trigger)."],
  ["care_rcd_media.delete", "0194 delete only via service-role retention purge / message cascade."],
  // KPI computed layer (0205): RLS SELECT is own-or-manager; there is NO member INSERT/UPDATE/DELETE BY
  // DESIGN — only the service-role compute jobs write these (bypassing RLS). A member direct-write would be
  // exactly the self-fabrication vector 0113 closed for the ELO. Each absence is the control.
  ["agent_baseline.insert", "0205 service-role compute jobs only; a member insert could self-fabricate a baseline (cf. 0113)."],
  ["agent_baseline.update", "0205 service-role recompute only; members never edit their own baseline stats."],
  ["agent_baseline.delete", "0205 service-role only; baselines are managed by the compute jobs, never member-deleted."],
  ["kpi_snapshot.insert", "0205 service-role compute jobs only; a member insert could fabricate a KPI value."],
  ["kpi_snapshot.update", "0205 service-role recompute only; snapshots are append/upsert by the jobs, not members."],
  ["kpi_snapshot.delete", "0205 service-role only; drill-down integrity depends on snapshots not being member-deleted."],
  ["growth_record.insert", "0205 service-role compute jobs only; a member insert could fabricate a growth trajectory."],
  ["growth_record.update", "0205 service-role recompute only; members never edit their own growth record."],
  ["growth_record.delete", "0205 service-role only; growth history is managed by the compute jobs, never member-deleted."],
  // resolutions.update is NOT append-only: the 0005 "resolutions - all" for-all policy
  // (company-scoped) covers it, and the resolution REVIEW legitimately edits
  // observed_outcome/durability/reviewed_at (see /api/resolutions PATCH). It's listed
  // here only because this audit's parser doesn't expand `for all` to per-op coverage.
  // DELETE, by contrast, is genuinely blocked (0094 no-delete rule).
  ["resolutions.update", "Covered by the 0005 'resolutions - all' for-all policy; the resolution review legitimately updates observed_outcome/durability/reviewed_at (company-scoped). Not append-only for update — only delete is blocked (0094)."],
  ["resolutions.delete", "§3.1 resolutions are append-only for DELETE — blocked by the 0094 no-delete rule (do-instead-nothing)."],
  // Saved "Dissect a Conversation" topics (0097). Append-only by design: Close keeps a
  // saved topic, only an unsaved thread is discarded client-side; editing/removing a
  // saved dissection is out of scope for v1 (0097's own comment). Owner-only select +
  // insert exist; no update/delete policy = deny, which is the intended posture.
  ["dissect_topics.update", "§3.1 saved dissections are append-only (0097): editing is out of scope for v1 by design."],
  ["dissect_topics.delete", "§3.1 saved dissections are append-only (0097): Close keeps a saved topic; only an unsaved thread is discarded client-side."],

  // Brain evolution events — §3.4/§7.5 audit trail.
  [
    "brain_evolution_events.update",
    "§7.5 brain evolution is immutable so distrust-of-evolution can review.",
  ],
  [
    "brain_evolution_events.delete",
    "§7.5 brain evolution is immutable so distrust-of-evolution can review.",
  ],

  // problem_signals — link table between problems and signals,
  // immutable evidence-of-evidence.
  ["problem_signals.update", "Link table; updates would falsify evidence trail."],
  ["problem_signals.delete", "Link table; deletes would falsify evidence trail."],

  // Reference data (signal_sources, problem_thresholds) — system
  // configuration, only mutable by ops via service-role.
  ["signal_sources.insert", "System-config table; only ops/service-role writes."],
  ["signal_sources.update", "System-config table; only ops/service-role writes."],
  ["signal_sources.delete", "System-config table; only ops/service-role writes."],
  ["problem_thresholds.insert", "System-config table; only ops/service-role writes."],
  ["problem_thresholds.update", "System-config table; only ops/service-role writes."],
  ["problem_thresholds.delete", "System-config table; only ops/service-role writes."],

  // chat_participants — uses soft-delete via left_at, not row deletion.
  [
    "chat_participants.delete",
    "Soft-delete via left_at column; hard delete would lose audit trail.",
  ],

  // chat_topics — topics are not deleted by users; closing via the
  // close_topic RPC is the lifecycle end-state.
  ["chat_topics.delete", "Topics close via RPC, never delete (§3.1)."],

  // Tenant lifecycle — companies and profiles are deleted at the ops
  // level (account closure, GDPR right-to-be-forgotten) via direct
  // service-role access, not via PostgREST. Exposing a user-callable
  // DELETE policy would let a malicious admin nuke the tenant from a
  // browser bug.
  [
    "companies.delete",
    "Tenant deletion is an ops action; service-role only via direct DB access. No user-facing policy.",
  ],
  [
    "profiles.delete",
    "Profile is the auth-user-to-company link. Deletion happens via cascade from auth.users (account closure), not via direct delete.",
  ],

  // Feedback (0018) — append-only per §3.1. Status updates are
  // permitted (the trigger emits a feedback.status_changed event on
  // each transition); rows are never deleted. The §1.1 'data-as-
  // asset' rule applies — even rejected/declined feedback is
  // preserved as part of the record.
  [
    "feedback.delete",
    "§3.1 append-only. Feedback is permanent record; declined/duplicate marked via status, never deleted.",
  ],
  [
    "smoke_test_versions.delete",
    "§3.1 append-only. New checklist edits create new versions; old versions remain referenceable from prior results.",
  ],
  [
    "smoke_test_results.update",
    "§3.1 append-only. A re-test by the same tester appends a new row, preserving the journey of fail → fix → pass.",
  ],
  [
    "smoke_test_results.delete",
    "§3.1 append-only. Test results are permanent measurement record.",
  ],
  [
    "task_messages.update",
    "§3.1 append-only. The task thread is the record — no edits, no deletes.",
  ],
  [
    "task_messages.delete",
    "§3.1 append-only. The task thread is the record — no edits, no deletes.",
  ],
  [
    "task_participants.delete",
    "Participants leave a task by setting left_at, never by deletion. Engagement history (last_engaged_at, engagement_count) is constitutional record per A10 transparency.",
  ],
  [
    "chat_topic_decisions.delete",
    "§A1 data-as-asset. An opened-by-mistake in-thread dialogue is resolved as chosen_path='defer', never deleted — the constitutional meaning of 'not enough understanding yet' is exactly this record.",
  ],

  // ─── Live Sales Coach (0070/0079/0080) — §3.1 append-only ─────────────
  // The coaching event chain mirrors the core events chain: a call's
  // transcript, cues, outcomes and summary are an immutable record so the
  // post-call review + retrospective analysis (§1.2) are trustworthy.
  [
    "coaching_sessions.delete",
    "§3.1 a coaching session is a permanent record — ended/archived via status, never deleted.",
  ],
  [
    "coaching_transcript_segments.update",
    "§3.1 append-only. The diarized transcript is the record; corrections append (e.g. one-tap re-label), never edit.",
  ],
  [
    "coaching_transcript_segments.delete",
    "§3.1 append-only. Transcript segments are permanent; a call's record is not erased.",
  ],
  [
    "coaching_cues.update",
    "§3.1 append-only. Each cue is an immutable event; rep-marked 'used' appends a new signal, never edits the cue.",
  ],
  [
    "coaching_cues.delete",
    "§3.1 append-only. Cues are the permanent record of what the coach said, when.",
  ],
  [
    "coaching_cue_outcomes.update",
    "§3.1 append-only (0079). A cue's outcome/trigger is measured record — §3.5 measures consequence, never edits it.",
  ],
  [
    "coaching_cue_outcomes.delete",
    "§3.1 append-only. Cue-outcome rows are permanent measurement record.",
  ],
  [
    "sales_coach_corpus_versions.update",
    "§3.1 append-only. A new methodology/product corpus edit appends a new VERSION; old versions remain referenceable (same shape as smoke_test_checklists).",
  ],
  [
    "sales_coach_corpus_versions.delete",
    "§3.1 append-only. Corpus versions are the audit trail of how the team's methodology evolved.",
  ],
  [
    "after_pitch_summaries.update",
    "§3.1 append-only — 0080 enforces this with a do-instead-nothing rule; a re-run appends a new summary row.",
  ],
  [
    "after_pitch_summaries.delete",
    "§3.1 append-only. After-pitch summaries are permanent growth record.",
  ],

  // ─── C.A.R.E support chain (0034–0038, 0042) — §3.1 append-only ───────
  // DB-ENFORCED append-only: 0034/0035/0036 install do-instead-nothing rules
  // on support_messages / support_conversation_events / support_resolutions /
  // support_ai_co_pilot_edits. Widget-side rows are written by the SERVICE-ROLE
  // server (the widget never holds a JWT), so the missing insert policies are
  // intentional — anon has no direct write path. A missing policy is deny-all,
  // never over-permissive.
  [
    "support_customers.delete",
    "§3.1 a customer record is permanent; widget-created via service-role, never deleted.",
  ],
  [
    "support_conversations.insert",
    "Created by the widget via the SERVICE-ROLE server (0034) — no anon/user-client insert path.",
  ],
  [
    "support_conversations.delete",
    "§3.1 a conversation is a permanent record — closed via status, never deleted.",
  ],
  [
    "support_messages.update",
    "§3.1 append-only (0034 do-instead-nothing); the coach_grade refinement (0037) is server-side/service-role only.",
  ],
  [
    "support_messages.delete",
    "§3.1 append-only — 0034 blocks deletes with a do-instead-nothing rule.",
  ],
  [
    "support_conversation_events.insert",
    "Append-only audit log written by triggers + the service-role server (0035) — no user-client insert.",
  ],
  [
    "support_conversation_events.update",
    "§3.1 append-only — 0035 do-instead-nothing rule.",
  ],
  [
    "support_conversation_events.delete",
    "§3.1 append-only — 0035 do-instead-nothing rule.",
  ],
  [
    "support_resolutions.update",
    "§3.1 append-only — 0036 do-instead-nothing; a correction is a NEW capture, never an edit.",
  ],
  [
    "support_resolutions.delete",
    "§3.1 append-only — 0036 do-instead-nothing rule.",
  ],
  [
    "support_durability_checks.insert",
    "Scheduled + recorded server-side via service-role (0036 trigger) — no user-client insert.",
  ],
  [
    "support_durability_checks.delete",
    "§3.1 append-only. A durability re-check is a permanent measurement record.",
  ],
  [
    "support_ai_co_pilot_edits.update",
    "§3.1 append-only — 0036 do-instead-nothing rule.",
  ],
  [
    "support_ai_co_pilot_edits.delete",
    "§3.1 append-only — 0036 do-instead-nothing rule.",
  ],
  [
    "care_widget_load_events.insert",
    "Widget-bootstrap telemetry logged server-side via service-role (0038) — no user-client insert.",
  ],
  [
    "care_widget_load_events.update",
    "§3.1 append-only telemetry — a load event is immutable once recorded.",
  ],
  [
    "care_widget_load_events.delete",
    "§3.1 append-only telemetry.",
  ],
  [
    "care_agent_state.delete",
    "Presence/capacity is UPSERTED (0042) — set to offline, never deleted; the row IS the agent's current state.",
  ],

  // ─── CRM (0049) — §3.1 append-only events + soft-archive ──────────────
  [
    "crm_accounts.delete",
    "§3.1 soft-archive via status='archived' (0049) — accounts are never hard-deleted.",
  ],
  [
    "crm_activity_events.insert",
    "Append-only activity events written server-side via service-role (0049) — every state change is an immutable event.",
  ],
  [
    "crm_activity_events.update",
    "§3.1 append-only — activity events are immutable (0049).",
  ],
  [
    "crm_activity_events.delete",
    "§3.1 append-only — activity events are immutable (0049).",
  ],

  // ─── Departments + Files (0055, 0056) — soft-archive / soft-delete ────
  [
    "departments.delete",
    "§3.1 soft-archive — 0055 explicitly 'NEVER delete a department; archive' (archived_at).",
  ],
  [
    "profile_departments.update",
    "Pure membership join table (0055) — a profile joins/leaves via insert/delete; there is no updatable column.",
  ],
  [
    "files.delete",
    "§3.1 soft-delete via deprecated_at — 0056 files_preserve_immutable; a file asset is never hard-deleted.",
  ],

  // ─── Finance ledger/subledger/config (0116–0153) — §3.1 append-only + DEFINER-write ───
  // These tables carry NO direct insert/update/delete RLS policy BY DESIGN. Every write goes
  // through a SECURITY DEFINER posting/settlement/close function (fin_post_system_entry and the
  // AP/AR/expense/banking/year-close RPCs), which runs as table owner and BYPASSES RLS. The
  // client is deliberately given a SELECT-only surface: a direct write policy on the ledger would
  // BREAK the controlled-write model (you must post through the guarded function — you can never
  // insert a raw journal/payment/receipt row, or edit a posted one, from the client).
  // Verified 2026-07-13 (ground-up audit): no src/ code inserts/updates/deletes any of these
  // tables directly; all mutations are RPC → DEFINER. Config tables use a status/is_active
  // lifecycle, never hard-delete, so historical postings keep resolving their dimension.

  // Gap-free entry-numbering counter (0118) — internal machinery of the posting functions.
  ["fin_entry_counters.insert", "Incremented atomically inside the DEFINER posting functions (0118/0122) — no client write path; a direct policy would let a client skip/reuse entry numbers, breaking gap-free numbering."],
  ["fin_entry_counters.update", "The next-entry-no is claimed only by the DEFINER posting functions — a client update would corrupt gap-free sequential numbering."],
  ["fin_entry_counters.delete", "§3.1 the counter is permanent per-company machinery — deleting it would reset/duplicate entry numbers."],

  // Approval delegation (0168) — a privilege-granting row; revocation is deliberately RPC-only.
  ["fin_approval_delegations.update", "There is intentionally NO update path. A delegation is revoked through fin_revoke_delegation (which checks that the caller is the delegator, or a controller/CFO) — it is never edited. An UPDATE policy would let someone silently EXTEND a delegation's window, quietly restoring approval authority that was supposed to have lapsed, with an audit trail that shows nothing happened. Revoke-and-reissue is the honest path and leaves both events on the record."],

  // Posted depreciation slices (0166) — history, not a worklist row.
  ["fin_depreciation_entries.insert", "Written ONLY by the DEFINER RPC fin_run_depreciation (0166), which locks the asset, clamps the slice to the remaining depreciable base (so net book value can never fall below salvage), and posts the balanced Dr Depreciation / Cr Accumulated entry. A direct client insert would bypass the salvage clamp and the (asset, period) unique — the two things that stop the books claiming an asset is worth less than scrap, or depreciating it twice."],
  ["fin_depreciation_entries.update", "§3.1 append-only — a `do instead nothing` RULE blocks UPDATE (rules bind service-role and direct SQL too). A posted depreciation slice is history; it is corrected by a reversing entry, never by editing the record of what was posted."],
  ["fin_depreciation_entries.delete", "§3.1 append-only — `do instead nothing` RULE blocks DELETE. Deleting a slice would silently understate accumulated depreciation and overstate the asset on the balance sheet, and the ledger would still balance."],

  // Corporate-card reconciliation matches (0160) — mirrors fin_reconciliation_matches (0145).
  ["fin_card_matches.insert", "Created ONLY by the DEFINER RPCs fin_auto_match_card / fin_match_card_txn (0160), which lock the card line, verify BOTH the card txn and the expense item belong to the caller's company, and enforce the one-match-per-charge + one-match-per-claim uniques. A direct client insert would bypass those checks and could substantiate a charge with another company's claim, or reimburse one claim against two charges."],
  ["fin_card_matches.update", "A match is not edited — it is deleted and re-made through the RPC, so the matched_by/matched_at attribution stays true. Mirrors fin_reconciliation_matches (0145), which is the deciding precedent for this whole surface (§A28)."],

  // Dunning / collections chase history (0159) — evidence, not a worklist row.
  ["fin_dunning_events.insert", "Written ONLY by the DEFINER RPC fin_record_dunning_action (0159) — no direct client insert path, so the recorded actor cannot be forged. A chase record is a claim about the outside world ('we sent this notice on this date'); it must be minted through the controlled path."],
  ["fin_dunning_events.update", "§3.1 append-only — a `do instead nothing` RULE blocks UPDATE (rules bind service-role and direct SQL too, unlike RLS). An editable chase record is not evidence: collections disputes are exactly the case where the history must be trustworthy."],
  ["fin_dunning_events.delete", "§3.1 append-only — `do instead nothing` RULE blocks DELETE. The chase trail is permanent record; a deleted reminder is indistinguishable from one never sent."],

  // Finance audit trail (0120) — an audit log you can write/edit/delete is not an audit log.
  ["fin_audit_log.insert", "§3.1 finance audit trail (0120): written by triggers/DEFINER only — no client insert path; a direct policy would let actors forge audit entries."],
  ["fin_audit_log.update", "§3.1 finance audit trail is immutable — an editable audit log is worthless as evidence."],
  ["fin_audit_log.delete", "§3.1 finance audit trail is permanent record — never deleted."],

  // Subledger→GL posting link (0122) — the traceability from a bill/invoice to its journal entry.
  ["fin_source_postings.insert", "Written only by the DEFINER posting functions (0122) — no client insert; the link IS the source→GL traceability."],
  ["fin_source_postings.update", "§3.1 immutable — the source→GL posting link is permanent evidence of what posted where."],
  ["fin_source_postings.delete", "§3.1 immutable — deleting a posting link would sever a journal entry from its source document."],

  // AP payments (0124) — recorded via the DEFINER pay-bill function through over-pay/lock guards.
  ["fin_payments.insert", "AP payments are recorded via the DEFINER pay-bill RPC (0124) — never a direct client insert; settlement must pass the over-payment + 0127 lock guards."],
  ["fin_payments.update", "§3.1 append-only — a payment is corrected by a reversing entry, never edited."],
  ["fin_payments.delete", "§3.1 append-only — a payment is never deleted; correct via reversal."],

  // AR receipts (0132) — recorded via the DEFINER receive-payment function through settlement guards.
  ["fin_receipts.insert", "AR receipts are recorded via the DEFINER receive-payment RPC (0132) — never a direct client insert; settlement passes the over-receive + 0132 lock guards."],
  ["fin_receipts.update", "§3.1 append-only — a receipt is corrected by reversal, never edited."],
  ["fin_receipts.delete", "§3.1 append-only — a receipt is never deleted; correct via reversal."],

  // Bank-reconciliation matches (0145) — created by the DEFINER match RPC.
  ["fin_reconciliation_matches.insert", "Created by the DEFINER bank-match RPC (0145) — no direct client insert."],
  ["fin_reconciliation_matches.update", "§3.1 append-only — a match is undone by the txn status, not by editing the match record."],
  ["fin_reconciliation_matches.delete", "§3.1 append-only — the reconciliation trail is permanent."],

  // Year-end close (0151) — performed atomically by the DEFINER fin_year_end_close function.
  ["fin_year_closes.insert", "Performed by the DEFINER fin_year_end_close RPC (0151) — never a direct client insert; the close runs the Dr-revenue/Cr-expense/RE roll-up atomically."],
  ["fin_year_closes.update", "§3.1 a closed year is immutable — reopening is a new event, never an edit of the close record."],
  ["fin_year_closes.delete", "§3.1 a year-end close is permanent record — never deleted."],

  // Status-lifecycle documents — never deleted; rejected/reconciled via status (data-as-asset).
  ["fin_expense_reports.delete", "§1.1 data-as-asset. Status lifecycle (0125): draft→submitted→approved→reimbursed / rejected — a report is rejected via status, never deleted."],
  ["fin_bank_transactions.delete", "Status lifecycle (0145): unmatched→matched — an imported transaction is reconciled via status, never deleted; the bank record is permanent."],

  // Config/dimension tables — deactivate/close, never hard-delete, so historical postings resolve.
  ["fin_cost_centers.delete", "Deactivate model (0147): is_active=false, never hard-delete — historical postings must keep resolving their cost center."],
  ["fin_projects.delete", "Lifecycle model (0147): status active→closed, never hard-delete — historical postings + project profitability must keep resolving the project."],
  ["fin_tax_codes.delete", "Deactivate model (0150): is_active=false, never hard-delete — posted transactions must keep resolving the tax code that applied."],
]);

// ─── Parse migrations ─────────────────────────────────────────────────

const files = readdirSync(MIGRATIONS_DIR)
  .filter((f) => f.endsWith(".sql"))
  .sort();

// table → { rlsEnabled: bool, policies: Set<op>, drops: Set<op> }
const tables = new Map();
function ensure(name) {
  if (!tables.has(name)) {
    tables.set(name, {
      rlsEnabled: false,
      policies: new Set(),
      droppedTable: false,
      created: false,
    });
  }
  return tables.get(name);
}

// Tables that are INTENTIONALLY created without RLS (must be justified, same discipline
// as ALLOWLIST). Empty today: every table carries tenant isolation. A stateless/global
// reference table with no tenant data would go here WITH a reason — never silently.
const RLS_EXEMPT = new Map([]);

const RLS_ENABLE_RE = /alter\s+table\s+(?:public\.)?(\w+)\s+enable\s+row\s+level\s+security/gi;
// Policy names may be double-quoted ("files - select") OR a bare identifier
// (files_select). The original regex only matched the quoted form, so every
// table whose policies use unquoted names (0055 departments, 0057 files, …)
// was reported as having NO policies — a parser false-positive, not a real gap.
const POLICY_RE =
  /create\s+policy\s+(?:"[^"]+"|\w+)\s+on\s+(?:public\.)?(\w+)\s+for\s+(select|insert|update|delete|all)\b/gi;
const DROP_TABLE_RE = /drop\s+table\s+(?:if\s+exists\s+)?(?:public\.)?(\w+)/gi;
// Real CREATE TABLE — requires the opening `(` after the name so a PROSE mention inside a
// SQL comment (e.g. "-- `create table if not exists` above …") can't be mistaken for a real
// table. Used to catch tables created but never `enable row level security` — invisible to
// the per-operation policy check below, and the most severe case (no tenant isolation at all).
const CREATE_TABLE_RE =
  /create\s+table\s+(?:if\s+not\s+exists\s+)?(?:public\.)?(\w+)\s*\(/gi;

// ─── Tenant-pin check: the implicit WITH CHECK trap (found 2026-07-13, fixed by 0154) ──
//
// Postgres reuses an UPDATE/ALL policy's USING expression as its WITH CHECK when no explicit
// `with check` is given. That is SAFE when USING pins the tenant (`company_id = auth_company_id()`),
// because the NEW row must satisfy it too. It is NOT safe when USING has a TOP-LEVEL `or` whose
// branch doesn't mention the tenant — e.g. the real bug in files_update (0057):
//
//     using ( uploader_id = auth.uid() or exists(<admin in same company>) )
//
// The uploader branch is satisfied regardless of company_id, so the implicit check let an uploader
// UPDATE their own file's company_id into ANOTHER tenant. A top-level `or` is the tell: it means at
// least one branch can pass without pinning the row's company.
//
// Note the depth test: an `or` NESTED inside an exists(...) (the CARE/coaching policies' role-choice,
// `is_support_agent or role in (...)`) is fine — the surrounding exists() still pins the company. Only
// a depth-0 `or` breaks the pin. That distinction is why this check has zero false positives here.
const POLICY_BODY_RE =
  /create\s+policy\s+("[^"]+"|\w+)\s+on\s+(?:public\.)?(\w+)\s+for\s+(select|insert|update|delete|all)\b([\s\S]*?);/gi;

// ─── Write-pin check #2: an EXPLICIT check that forgets the tenant (found 2026-07-13, fixed by 0155) ──
//
// The check above catches a MISSING with-check. This one catches a PRESENT one that doesn't pin the
// tenant. after_pitch_summaries (0080) declared:
//
//     for insert with check ( agent_id = auth.uid() );
//
// …on a table that carries `company_id uuid not null`. The agent is pinned, the TENANT is not — so a
// caller could insert a row stamped with another company's id. Rule: if a table HAS a company_id column,
// its insert/all policy must constrain company_id somewhere in the policy body.
// Extract each create-table body with a paren-DEPTH scan rather than a regex. Two reasons a regex
// fails here, both caught by the tests: (1) column definitions contain nested parens — numeric(19,4),
// check (status in (...)) — so a non-greedy `\(([\s\S]*?)\)` truncates at the first ')'; (2) anchoring
// the close to `\n)` silently misses a SINGLE-LINE create table, which would let such a table evade
// the company_id detection entirely (a real hole: the check would never fire for it).
const CREATE_TABLE_OPEN_RE =
  /create\s+table\s+(?:if\s+not\s+exists\s+)?(?:public\.)?(\w+)\s*\(/gi;
function eachCreateTableBody(sql, cb) {
  let m;
  while ((m = CREATE_TABLE_OPEN_RE.exec(sql))) {
    const name = m[1];
    let i = CREATE_TABLE_OPEN_RE.lastIndex;
    let depth = 1;
    while (i < sql.length && depth > 0) {
      const c = sql[i];
      if (c === "(") depth++;
      else if (c === ")") depth--;
      i++;
    }
    cb(name, sql.slice(CREATE_TABLE_OPEN_RE.lastIndex, i - 1));
  }
  CREATE_TABLE_OPEN_RE.lastIndex = 0;
}
const tablesWithCompanyId = new Set();

// Policies intentionally exempt from the write-pin rules. Same discipline as ALLOWLIST: a concrete,
// VERIFIED reason, never "we think it's fine". Each below was traced to the mechanism that makes the
// missing company_id pin harmless.
const TENANT_PIN_EXEMPT = new Map([
  [
    "own profile - insert@profiles",
    "profiles.id is the auth.users PK — you can only insert YOUR OWN row, and it already exists (handle_new_user creates it with company_id NULL), so a second insert violates the PK. company_id is set only by the DEFINER onboarding/invite flows and frozen against self-change by the 0090 trigger.",
  ],
  [
    "notification_subscriptions_insert_own@notification_subscriptions",
    "company_id here is inert metadata: push delivery targets by USER, not company — sender.ts selects `.in('user_id', userIds)` (src/lib/notifications/sender.ts:103), never by company_id. A forged company_id cannot route another company's notifications to anyone. The legit route sets it from server-side getCurrentCompanyId().",
  ],
  // ── Trigger-frozen tenants ────────────────────────────────────────────
  // NOTE: this audit reads RLS only — it cannot see TRIGGERS. A trigger that freezes company_id is
  // strictly STRONGER than an RLS with-check (it also binds service-role, which RLS does not), so these
  // are safe. They must be exempted WITH the trigger named, never waved through.
  [
    "own profile - update@profiles",
    "company_id/role are frozen by the 0090 guard trigger (end-user writes cannot change them; DEFINER onboarding/invite flows and service_role pass). The RLS `using (id = auth.uid())` limits you to your own row; the trigger — which this RLS-only audit cannot see — pins the tenant.",
  ],
  [
    "chat_messages - update own recent@chat_messages",
    "0068 installs a guard trigger that raises if NEW.company_id / topic_id / author_id differ from OLD — 'only body is editable, history kept'. So the 30-minute self-edit cannot move a message between tenants; the trigger (invisible to this RLS-only audit) freezes company_id.",
  ],
  [
    "notification_subscriptions_delete_own@notification_subscriptions",
    "`using (user_id = auth.uid())` pins something STRICTER than the tenant: you may delete only YOUR OWN subscription rows — never your company's, let alone another company's. A company_id pin would be weaker, not stronger.",
  ],
  [
    "crm_accounts_insert@crm_accounts",
    "Vendor-global back-office table (0049): scoping dimension is is_vendor_super_admin(), not the tenant. company_id names the CUSTOMER company the vendor manages — a vendor super-admin creating an account for any company is the feature, and no one else can write it at all.",
  ],
  [
    "crm_accounts_select@crm_accounts",
    "Vendor-global back-office table (0049): reads are gated on is_vendor_super_admin(), which IS the authorization boundary here — the vendor manages every customer company, so the tenant is deliberately not the scoping dimension. No customer user can read this table at all (the 2026-07-07 CRITICAL fix, 3b150b8, is exactly this gate). Not a cross-tenant read: there is no tenant to cross into.",
  ],
  [
    "crm_accounts_update@crm_accounts",
    "Same as crm_accounts_insert: vendor-global table gated on is_vendor_super_admin(). The tenant is not the scoping dimension — managing any customer company's account IS the vendor's job, and no customer user can write this table at all.",
  ],
  // ── 0214 founder session-monitoring (sanctioned cross-tenant exemption, founder-directed 2026-08-16) ──
  [
    "vendor_monitoring_scope - all@vendor_monitoring_scope",
    "Vendor-global founder-monitoring allowlist (0214 exemption): scoping dimension is is_vendor_super_admin(), not the tenant. The rows ARE company_ids (which companies a founder may monitor) — company_id is the DATA here, not the actor's tenant — so a company_id pin is meaningless. No customer user can read or write this table at all. Same class as crm_accounts (vendor-global, 0049).",
  ],
  [
    "vendor_monitoring_access_log - select@vendor_monitoring_access_log",
    "Vendor-global audit trail (0214 exemption): reads gated on is_vendor_super_admin() — the founders reviewing their OWN monitoring access. Not a cross-tenant read: no customer user can read it, and company_id names the monitored company, not a tenant to cross into. Same class as crm_accounts_select.",
  ],
  // ── 0602 support requests (Gong C-COM-14): a report its author chose to send to EloState support ──
  [
    "feedback - support reads sent@feedback",
    "0602: EloState support (is_vendor_super_admin(), 0089) reads a feedback row only when its author sent it (a support_requests row for that report exists, written only by the report's author in their own company). Not blanket cross-tenant access: nothing a customer did not send is readable, in keeping with 0214's founder constraint. The tenant's own read stays the separate company_id policy.",
  ],
]);

// True if `using` contains an ` or ` at paren-depth 0 (a top-level disjunction).
function hasTopLevelOr(using) {
  let depth = 0;
  const s = using.toLowerCase();
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === "(") depth++;
    else if (c === ")") depth--;
    else if (depth === 0 && s.startsWith(" or ", i)) return true;
  }
  return false;
}

// policyKey (name@table) → last-seen definition. Migrations are applied in order, so the LAST
// create-policy for a given name wins (drop-and-recreate is the fix idiom); evaluating an earlier,
// superseded definition would flag a bug that a later migration already fixed.
const latestPolicy = new Map();

// Recognize the dynamic policy-creation idiom used in 0001:
//
//   do $$ declare t text;
//   begin
//     foreach t in array array['tasks','team_members','decisions',...]
//     loop
//       execute format('create policy "%1$s - all" on %1$s for all ...', t);
//     end loop;
//   end $$;
//
// Without this, the static parser sees `on %1$s` and misses every
// table the block covers. We extract the array literal and the
// operation keyword, then apply the operation to each named table.
const DO_FOREACH_RE =
  /foreach\s+\w+\s+in\s+array\s+array\[([^\]]+)\][\s\S]*?execute\s+format\(\s*'\s*create\s+policy\s+"[^"]+"\s+on\s+%1\$s\s+for\s+(select|insert|update|delete|all)/gi;

/**
 * VIEWS THAT BYPASS RLS.
 *
 * A Postgres view runs with the privileges of its OWNER unless it is declared
 * `with (security_invoker = true)`. Migrations run as the table owner — so a view created without that
 * option reads its base tables WITHOUT applying the querying user's RLS policies.
 *
 * That is not a hardening nicety. It is a CROSS-TENANT READ: any authenticated user selecting from such a
 * view sees every company's rows, while `rls:audit` reports green, because every underlying TABLE is
 * correctly protected. The hole is in the lens, not the data.
 *
 * The project already learned this once — migration 0052_views_security_invoker.sql exists for exactly this
 * reason, and every finance view through 0150 sets the option. It was learned, codified in a migration, and
 * then NOT ENCODED IN A CHECK — so I broke it again in 16 views in a single session, and the audit stayed
 * green the entire time.
 *
 * A lesson that lives only in a past migration is a lesson the next author will re-learn the hard way.
 * This check is that lesson, made structural.
 */
const VIEW_RE = /create\s+(?:or\s+replace\s+)?view\s+(?:public\.)?(\w+)([\s\S]{0,120}?)\bas\b/gi;
// `alter view X set (security_invoker = true)` is the OTHER way to make a view safe, and the codebase uses
// it heavily (0052, 0060, 0071, 0076 all recreate a view and then ALTER it on a later line). A checker that
// only looked at the CREATE statement would flag all four as leaks.
//
// That false-positive matters more than it sounds. An audit that cries wolf on migrations that are
// correctly written is an audit people learn to skip — and the one real leak then rides in behind six fake
// ones. (§A25: a false match is worse than a miss.) So: track each view's state across migrations IN ORDER,
// last statement wins.
const VIEW_ALTER_RE =
  /alter\s+view\s+(?:public\.)?(\w+)\s+set\s*\(\s*security_invoker\s*=\s*true\s*\)/gi;

/** view name → { safe: boolean, file: string } — the state after the most recent statement touching it. */
const viewState = new Map();

for (const f of files) {
  const sql = readFileSync(join(MIGRATIONS_DIR, f), "utf8").toLowerCase();

  let m;
  while ((m = VIEW_RE.exec(sql))) {
    const [, viewName, between] = m;
    viewState.set(viewName, {
      safe: /security_invoker\s*=\s*true/.test(between),
      file: f,
    });
  }
  VIEW_RE.lastIndex = 0;

  // An ALTER later in the SAME file (or any later migration) repairs a view created without the option.
  while ((m = VIEW_ALTER_RE.exec(sql))) {
    viewState.set(m[1], { safe: true, file: f });
  }
  VIEW_ALTER_RE.lastIndex = 0;

  while ((m = RLS_ENABLE_RE.exec(sql))) {
    ensure(m[1]).rlsEnabled = true;
  }
  RLS_ENABLE_RE.lastIndex = 0;

  while ((m = POLICY_RE.exec(sql))) {
    const t = ensure(m[1]);
    if (m[2] === "all") {
      OPS.forEach((op) => t.policies.add(op));
    } else {
      t.policies.add(m[2]);
    }
  }
  POLICY_RE.lastIndex = 0;

  while ((m = DO_FOREACH_RE.exec(sql))) {
    const arrayLiteral = m[1];
    const op = m[2];
    const tableNames = [...arrayLiteral.matchAll(/'([^']+)'/g)].map(
      (x) => x[1]
    );
    for (const name of tableNames) {
      const t = ensure(name);
      if (op === "all") {
        OPS.forEach((o) => t.policies.add(o));
      } else {
        t.policies.add(op);
      }
    }
  }
  DO_FOREACH_RE.lastIndex = 0;

  while ((m = DROP_TABLE_RE.exec(sql))) {
    ensure(m[1]).droppedTable = true;
  }
  DROP_TABLE_RE.lastIndex = 0;

  while ((m = CREATE_TABLE_RE.exec(sql))) {
    ensure(m[1]).created = true;
  }
  CREATE_TABLE_RE.lastIndex = 0;

  while ((m = POLICY_BODY_RE.exec(sql))) {
    const [, rawName, tbl, op, body] = m;
    const name = rawName.replace(/"/g, "");
    latestPolicy.set(`${name}@${tbl}`, { table: tbl, op, body, file: f });
  }
  POLICY_BODY_RE.lastIndex = 0;

  eachCreateTableBody(sql, (name, body) => {
    if (/\bcompany_id\b/i.test(body)) tablesWithCompanyId.add(name);
  });
}

// ─── Tenant-pin findings ──────────────────────────────────────────────
// Two distinct traps, both letting a caller write a row into ANOTHER tenant:
//   (a) implicit  — no `with check`, and USING has a top-level `or` that skips the tenant (files_update).
//   (b) explicit  — a `with check` that simply never constrains company_id (after_pitch_summaries).
const tenantPinFindings = [];
for (const [key, p] of latestPolicy) {
  if (TENANT_PIN_EXEMPT.has(key)) continue;
  const hasCheck = /with\s+check/i.test(p.body);

  // (a) update/all with NO explicit check → Postgres reuses USING; a top-level `or` breaks the pin.
  if (!hasCheck && (p.op === "update" || p.op === "all")) {
    const um = p.body.match(/using\s*\(([\s\S]*)\)\s*$/i);
    if (um && hasTopLevelOr(um[1].replace(/\s+/g, " ").trim())) {
      tenantPinFindings.push({ key, op: p.op, file: p.file, kind: "implicit check (top-level OR)" });
      continue;
    }
  }

  // (b) A WRITE policy (insert/update/delete/all) on a company_id-bearing table whose body never
  // constrains company_id. Covers the explicit-check trap (after_pitch_summaries: pinned the agent,
  // forgot the tenant) and — most consequentially — DELETE, where an unpinned USING would let a caller
  // destroy ANOTHER company's rows. A policy that pins something STRICTER than the tenant (e.g.
  // `user_id = auth.uid()`, which limits you to your own rows) is safe and belongs in TENANT_PIN_EXEMPT
  // with that reasoning, not silently.
  if (p.op !== "select" && tablesWithCompanyId.has(p.table)) {
    if (!/\bcompany_id\b/i.test(p.body)) {
      tenantPinFindings.push({ key, op: p.op, file: p.file, kind: "policy never pins company_id" });
    }
  }

  // (c) READ side — the highest-severity class: a SELECT policy on a company_id-bearing table that pins
  // NEITHER the tenant NOR an identity is a cross-tenant read (straight exfiltration). An IDENTITY pin
  // (`… = auth.uid()`) is accepted as safe because your identity belongs to exactly one company, so
  // "your own rows" is a strict SUBSET of "your company's rows" — narrower than a tenant pin, never
  // wider. That is why profiles / notification_subscriptions / dissect_topics / after_pitch_summaries
  // are sound despite never naming company_id (and why the 0155 forged row was invisible to its victim).
  if (p.op === "select" && tablesWithCompanyId.has(p.table)) {
    const pinsTenant = /\bcompany_id\b/i.test(p.body);
    const pinsIdentity = /auth\.uid\(\)/i.test(p.body);
    if (!pinsTenant && !pinsIdentity) {
      tenantPinFindings.push({
        key,
        op: p.op,
        file: p.file,
        kind: "SELECT pins neither the tenant nor an identity — cross-tenant READ",
      });
    }
  }
}

// ─── Find gaps ────────────────────────────────────────────────────────

const findings = [];
const noRlsFindings = [];
for (const [name, t] of tables) {
  if (t.droppedTable) continue;
  if (!t.rlsEnabled) {
    // Created but never `enable row level security` → NO tenant isolation at all. More severe
    // than a missing per-operation policy. Only flag genuinely-created tables (the map also holds
    // phantom entries from FK/policy references to system tables), and honor RLS_EXEMPT.
    if (t.created && !RLS_EXEMPT.has(name)) noRlsFindings.push(name);
    continue;
  }
  for (const op of OPS) {
    if (t.policies.has(op)) continue;
    const key = `${name}.${op}`;
    if (ALLOWLIST.has(key)) continue;
    findings.push({ table: name, op });
  }
}

// ─── Report ───────────────────────────────────────────────────────────

console.log("═══ ELOSTATE RLS policy audit ═══");
console.log(`  Migrations scanned:    ${files.length}`);
const rlsTables = [...tables.values()].filter(
  (t) => t.rlsEnabled && !t.droppedTable
);
console.log(`  RLS-enabled tables:    ${rlsTables.length}`);
console.log(`  Allowlisted omissions: ${ALLOWLIST.size}`);
console.log(`  Tables without RLS:    ${noRlsFindings.length}`);
console.log(`  Tenant-pin risks:      ${tenantPinFindings.length}`);
console.log(`  Missing policies:      ${findings.length}`);
// Resolved after every migration has been read, so a view repaired by a LATER migration is not flagged.
// (Within a single file, an ALTER is treated as winning over a CREATE — which is how 0071/0076 are written.)
const leakyViews = [...viewState.entries()]
  .filter(([, v]) => !v.safe)
  .map(([view, v]) => ({ view, file: v.file }));

console.log(`  RLS-bypassing views:   ${leakyViews.length}`);

if (VERBOSE) {
  console.log("\n  Per-table policy coverage:");
  for (const [name, t] of tables) {
    if (t.droppedTable || !t.rlsEnabled) continue;
    const covered = OPS.filter((op) => t.policies.has(op)).join("/");
    const missing = OPS.filter(
      (op) => !t.policies.has(op) && !ALLOWLIST.has(`${name}.${op}`)
    );
    const allowed = OPS.filter((op) => ALLOWLIST.has(`${name}.${op}`));
    console.log(
      `    ${name.padEnd(28)} have=${covered || "(none)"}  allowed=${
        allowed.join("/") || "(none)"
      }${missing.length ? `  MISSING=${missing.join("/")}` : ""}`
    );
  }
}

if (noRlsFindings.length > 0) {
  console.log(
    "\n  ⚠ Tables CREATED but never `enable row level security` (NO tenant isolation):"
  );
  for (const name of noRlsFindings.sort()) {
    console.log(`    ${name}`);
  }
  console.log(
    "\n  Each is fully exposed to any authenticated caller. Add\n" +
      "  `alter table <name> enable row level security;` + policies in a migration,\n" +
      "  or add it to RLS_EXEMPT in this script with a documented reason."
  );
}

if (tenantPinFindings.length > 0) {
  console.log(
    "\n  ⚠ UPDATE/ALL policies whose implicit WITH CHECK may not pin the tenant:"
  );
  for (const t of tenantPinFindings) {
    console.log(`    ${t.key}  (for ${t.op}, ${t.file}) — ${t.kind}`);
  }
  console.log(
    "\n  These have NO explicit `with check`, so Postgres reuses USING as the new-row check —\n" +
      "  but USING has a TOP-LEVEL `or` whose branch can pass without pinning company_id. A caller\n" +
      "  can UPDATE a row they own and move it into ANOTHER tenant (this is the real files_update\n" +
      "  bug, fixed by 0154). Add an explicit `with check (company_id = auth_company_id() and <...>)`\n" +
      "  — re-asserting the USING condition, since an explicit check REPLACES the implicit one —\n" +
      "  or add the policy to TENANT_PIN_EXEMPT with a documented reason."
  );
}

if (leakyViews.length > 0) {
  console.log("\n✗ VIEWS THAT BYPASS RLS (missing `with (security_invoker = true)`):\n");
  for (const v of leakyViews) {
    console.log(`    ${v.view.padEnd(34)} ${v.file}`);
  }
  console.log(
    "\n  A view without security_invoker runs as its OWNER, so the querying user's RLS policies are\n" +
      "  NOT applied to its base tables. Any authenticated user selecting from it reads EVERY company's\n" +
      "  rows — a cross-tenant leak this audit would otherwise report as GREEN, because the underlying\n" +
      "  tables ARE protected. The hole is in the lens, not the data.\n" +
      "  See 0052_views_security_invoker.sql — the project learned this once already."
  );
}

if (
  findings.length === 0 &&
  noRlsFindings.length === 0 &&
  tenantPinFindings.length === 0 &&
  leakyViews.length === 0
) {
  console.log(
    "\n✓ Every table has RLS enabled, every operation is covered or documented, every update/all\n" +
      "  policy pins the tenant on write, and every view runs as the invoker."
  );
  process.exit(0);
}

if (findings.length === 0) {
  console.log("\n✗ RLS gaps found (see above).");
  process.exit(1);
}

console.log("\n  Missing operations (must add a policy or allowlist):");
const byTable = new Map();
for (const f of findings) {
  if (!byTable.has(f.table)) byTable.set(f.table, []);
  byTable.get(f.table).push(f.op);
}
for (const [table, ops] of byTable) {
  console.log(`    ${table.padEnd(28)} ${ops.join(", ")}`);
}
console.log("\n✗ RLS policy gaps found.");
console.log(
  "  For each gap: either add a `create policy ... for <op>` in a new migration,\n" +
    "  or add an entry to ALLOWLIST in this script with a constitutional reason."
);
process.exit(1);
