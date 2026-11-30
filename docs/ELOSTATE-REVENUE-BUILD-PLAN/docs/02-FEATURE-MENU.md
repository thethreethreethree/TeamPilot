# 02 — Feature menu

Gong IDs are the teardown's (`reference/gong-teardown.json`). SETTLED = founder-decided or already in the code. DESIGNED = specified here, with stand-ins for open decisions. PROPOSAL = not built until decided.

| Phase | Feature | Gong | Status |
|---|---|---|---|
| 1 | Accounts: a record per company, name as events, find-or-create by key | F21.1 data | DESIGNED |
| 1 | Contacts: name, title, rank (`rankOf`), account | M21 `contacts` | DESIGNED |
| 1 | Backfill: each prospect's organisation becomes an account on an exact key match; near matches are suggested | — | DESIGNED |
| 1 | A call's people → contacts (from speaker names, confirmed by a person) | F29.1, by hand (R2) | DESIGNED |
| 1 | Deal contacts with a role (decision maker, champion, user, other) | F20.3 Contacts tab | DESIGNED |
| 1 | Account page: every deal, call, contact and task, as one timeline | F21.2, F21.3 | DESIGNED |
| 1 | Accounts list: name, open deals, amount open, last call, contacts, activity level | F21.1 | DESIGNED |
| 2 | Company stage list; a deal's stage as a stage id | F20.1 tabs | DESIGNED |
| 2 | Deal board: filters (rep, stage, close period, amount, account, warning), tabs saved per person, columns, roll-ups | F20.1, F20.13 | DESIGNED |
| 2 | Deal panel: Overview · Warnings · Contacts · Activity · Playbook · Brief | F20.3 | DESIGNED |
| 3 | Warnings: 7 kinds, company thresholds, nightly raise/clear events, chips and the Warnings tab with mitigations | F20.5 | DESIGNED |
| 3 | Playbooks: MEDDICC / BANT / SPICED / custom, letters on each deal | F20.6 | DESIGNED |
| 3 | AI Deal Reviewer: for each element, evidence from the deal's calls with the lines cited → a suggestion → the rep writes → the owner or manager validates | F20.7 | DESIGNED |
| 3 | AI-suggested deal updates: next steps from this and last week's calls, accepted or not | F20.4 | DESIGNED |
| 3 | Deal brief: what's happened, the risks, what's next, from all its calls, cited | F20.3 Briefs | DESIGNED |
| 4 | Win/loss: rate, and with vs without each tracker, competitor, contact count, call count, size; a rate from 5 closed deals per row (R6, decided 2026-11-30); each bar opens its deals; the math as CSV | F20.10 | DESIGNED |
| 4 | Deal drivers: per rep, the share of open deals with each warning; now / 30 / 90 days | F20.11 | DESIGNED |
| 4 | Account activity level, nightly | F21.4 | DESIGNED |
| 5 | Ask Anything over a deal or account (all its calls, notes and events), cited | #14, F13.8 | DESIGNED (extends `ask`, `ask-pipeline`) |
| 6 | Forecast board: per rep and manager rows; submission / metric / target columns | F22.1, F22.2 | DESIGNED |
| 6 | Submit; the deals behind each cell. No note: a free-text note is refused on purpose (0381), so legal erasure can reach everything a submission holds | F22.3 | DESIGNED (no note, on purpose) |
| 6 | Weekly snapshot; category movement; accuracy (green 85–115%) | F22.5–F22.7 | DESIGNED |
| 6 | Due day and reminder (in-app) | F22.4 | DESIGNED |
| 7 | Team revenue target per quarter on the forecast board (a manager sets their team's; the team row shows progress) | F23.4 | DESIGNED (founder picker 2026-11-27) |
| 8 | A deal's field history: stage, amount, close date, next call, source, account and name changes, from → to, who and when, on the deal panel's Activity tab, from the deal's own event log (remote_prospect_events). Owner isn't in it: a deal's rep can't be changed today, so there is no owner change to show | F23.11 | DESIGNED (founder picker 2026-11-27) |
| 8 | Forecast due day (a company setting, default Monday) and a nightly in-app reminder to each forecast submitter who hasn't submitted for the period by then; F22.4 above, built here | F22.4 | DESIGNED (founder picker 2026-11-27) |
| 9 | Recommended contacts from our own calls (no enrichment): on the deal panel's Contacts tab, the account's contacts linked to any of the account's calls ("Who was this?") who aren't on this deal — senior titles first, then how many calls; "Add to deal" gives them a role. Read through the caller's access | F26.6 | DESIGNED (P3 audit order) |
| 10 | Deal splits: a deal's revenue shared between 2–5 people of the company in whole percents summing to 100, the deal's rep always one of them; set by the rep or a manager the tree allows; the latest split is the deal's (append-only). The forecast board's Closed won and Open closing count each person's share. A co-owner can open the deals they co-own, read only, and their own board counts their share (founder picker 2026-11-28: "Co-owners see deals they co-own"); the access ends when the split stops naming them. A team view's rows are the people in it; a share credited to someone outside it is said under the board | F20.12 | DESIGNED (founder pickers 2026-11-28) |
| 10b | Splits beyond the forecast: on your own pipeline, the Open / Won / Lost totals are your share of the deals you own and co-own (labelled "your share" when a split applies). Win/loss and drivers stay as they are, on purpose: they count deals — won or lost, a warning raised — which a split doesn't divide; a deal row shows the deal's full amount | F20.12 | DESIGNED (founder picker 2026-11-28) |
| 11 | Sandbox company: a company flagged is_sandbox (only the server sets it) holding sample accounts, contacts, deals (stages, amounts, close dates, a split) and short sample calls on them, for trials, demos and training; every page in it says "Sample data". Made by an operator script (dry run by default) with an admin email the founder gives; sample reps get example.invalid addresses and no password. The seed refuses any company not flagged sandbox (§3.4: sample data never enters a real company) | F2.9 | DESIGNED (founder picker 2026-11-28) |
| 12 | Account depth: the account page's timeline filters; a stored account brief (where the account stands, what it cares about, risks, next steps — each point citing call lines; stale when a new call lands; erased with its calls); saved tabs on the accounts list; global search over accounts, deals and contacts. Not built: free-text account notes (erasure), contact briefs (later) | F13.4 F21.1 F21.2 F12.4 | DESIGNED (founder picker 2026-11-30) |
| 13 | Forecast depth: pacing to target; the board as CSV; attainment over four quarters; a deal's forecast category with a fixed-list reason and its moves; the nightly record keeps open deals' amount, stage and close date; stage-to-stage conversion from it | F22.5 F22.6 F22.9 F23.7 | DESIGNED (founder picker 2026-11-30) |
| — | Likelihood score, revenue predictor, red flag email, CRM write-back | F20.9 F22.8 F20.5 F20.2 | PROPOSAL (00, deliberately not built); splits moved to phase 10 (built) |
