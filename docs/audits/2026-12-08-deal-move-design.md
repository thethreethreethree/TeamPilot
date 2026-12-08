# Moving a deal to another rep — design (2026-12-08)

Decision: Revenue plan R13, founder picker 2026-12-08 "Move whole deal". Gong item F26.3 (admin reassign).

## What the founder chose

An admin moves a deal to a new rep. Its open to-dos and flow steps go with it; past calls stay credited to the rep who
made them; the move is recorded; the forecast and who can see the deal follow the new rep.

## The record today (survey of a database built from all 456 migrations)

[OBSERVED] `remote_prospects.rep_id` is set once (insert policy: the creator is the rep) and never changes
(`remote_prospects_no_update` rule). Everything that knows a deal's rep reads that column:

| Where | How it uses the rep | After a move it must |
|---|---|---|
| `remote_prospects.rmm_prospects_select` | the rep, or a manager whose tree allows the rep, sees the deal | use the current rep |
| 14 other policies (events, calls, tasks, contacts, briefs, notes, splits, step decisions, activities, enrolments, accounts) | `exists (select 1 from remote_prospects p where p.id = …)` — they inherit the deal's visibility | nothing: they follow the select policy |
| `deal_element_notes_insert` (validate), `deal_splits_insert` | the rep or their manager may validate / set a split | use the current rep |
| `rmm_pcalls_insert` | a call may be linked only if the deal's rep made it | use the current rep (the new rep's calls link; the old rep's stay linked) |
| `remote_prospects_current` view (`rep_id` column) | every board, forecast, risk, agent and API read | output the current rep |
| `rss_check_deal_split`, `rss_enrolment_consistent`, `rss_webhook_on_deal_stage` | read `p.rep_id` | use the current rep |
| `engage_enrolments.rep_id` | set to the deal's rep when someone is put in a flow; Today lists a rep's steps by it | stays as "enrolled under"; who works the step is the deal's current rep |
| `tasks.assignee_user_id` (to-dos linked through `remote_prospect_tasks`) | the person the to-do is for | open ones assigned to the old rep move to the new rep |
| `deal_splits` (latest row wins) | shares by person | a split naming the old rep is re-recorded with the new rep in their place |
| `deal_warning_snapshots.rep_id` | who could see that night's warnings | left as is: a night's snapshot belongs to the rep then; the new rep sees warnings from the move on |

App code reading the table directly for `rep_id` (5 routes and helpers) moves to the view.

## The design (§3.1: state derived from events, never edited)

1. **`deal_rep_moves`** — append-only (`no_update`, `no_delete` rules): company, deal, from_rep, to_rep, moved_by, when.
   Ids only, so erasure has nothing to remove (prospect erasure keeps the deal row; 0323/0409).
2. **`rss_deal_rep(deal)`** — the deal's current rep: the latest move's `to_rep`, else `remote_prospects.rep_id`. One
   function every rule and the view use (§2.2: one source for the verdict). `remote_prospects.rep_id` stays the rep
   who opened the deal, never edited.
3. **`rss_move_deal(deal, to_rep)`** — runs as the signed-in admin (so the to-do changes are recorded as theirs by the
   tasks trigger), called through the caller's client by `POST /prospects/[pid] {action:"move"}`. Checks: a company
   admin with MFA, same company, the new rep is an active member, not already the rep, the tree allows both reps. Records the move, re-records a split naming the old rep, and
   reassigns the deal's open to-dos from the old rep to the new one. One transaction: all or nothing.
4. Policies, view and the three functions above switch from `rep_id` to `rss_deal_rep(id)`.
5. **Who may move**: a company admin (`admin_roles()` or Sales Coach admin) whose reporting tree allows both reps.
6. **Screens**: the deal panel shows "Move to another rep" to admins; the deal's history shows "Moved from A to B by C".

## Not in this build

Moving all of one rep's deals at once (a leaver) — the same function in a loop; the screen comes after the single
move is proven. Past warning snapshots stay with the old rep.
