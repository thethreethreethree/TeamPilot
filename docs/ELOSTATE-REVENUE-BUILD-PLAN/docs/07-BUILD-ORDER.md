# 07 — Build order

Each phase is one TBC record. It's committed only after `npm run check` passes, its migration goes through `db:apply` and `verify:live`, then it's pushed (which deploys). Each phase ends in something you can open.

| Phase | Builds | You can look at |
|---|---|---|
| 1 | 0370 accounts, contacts, deal contacts, call contacts, backfill, erasure extension; routes; Accounts list and account page; account and contacts on the deal panel; "Who was this?" on the call | Accounts in Remote Sales, built from your existing pipeline |
| 2 | 0371 stages and saved views; Pipeline becomes the Deals board with filters, columns and roll-ups; panel tabs | The Deals board |
| 3 | 0372 warnings (nightly), playbooks, AI deal reviewer, suggested updates, deal brief | Warning chips, playbook letters, AI notes with cited lines |
| 4 | 0373 activity level; win/loss; deal drivers | Analytics (gated) |
| 5 | Ask Anything over a deal or an account | "Ask about this deal / account" |
| 6 | 0374 forecast boards, submissions, snapshots, accuracy | Forecast |
| 7 | Team revenue targets (F23.4; founder picker 2026-11-27) | The forecast board's team row with its target |
| 8 | A deal's field history (F23.11) and the forecast due day with an in-app reminder (F22.4); founder picker 2026-11-27 "Deal-flow batch" | The deal panel's Activity tab lists its field changes (stage, amount, close date, next call…); Forecast shows the due day and managers who haven't submitted get a bell reminder |
| 9 | Recommended contacts (F26.6): people on the deal's account heard on its calls who aren't on the deal | The deal panel's Contacts tab: "Heard on this account's calls", with "Add to deal" |
| 10 | Deal splits (F20.12; founder picker 2026-11-28 "Deal splits") | The deal panel's Overview: "Split" with each owner's share; the forecast board counts each person's share |
| 10b | Splits in your own pipeline's totals (founder picker 2026-11-28 "Splits in win/loss & drivers") | Your pipeline's Open / Won / Lost totals are your share, labelled |
| 11 | Sandbox company (F2.9; founder picker 2026-11-28 "Sandbox company") | A separate demo company with sample accounts, deals and calls, a "Sample data" banner on every page |
| 12 | Account depth (F13.4, F21.1, F21.2, F12.4; founder picker 2026-11-30 "Account depth"): 12a the account page's timeline filters (calls, deal changes, to-dos, one deal) and a stored account brief from its calls, every point citing lines, erased with the calls it read (§3.1.1); 12b saved tabs on the accounts list; 12c global search over accounts, deals and contacts. No free-text account notes (erasure can't reach free text about a customer — the F22.3 rule) | The account page filters its timeline and shows a brief with its cited lines; the accounts list keeps tabs; search finds an account, a deal or a contact by name |
| 13 | Forecast depth (F22.5, F22.6, F22.9, F23.7; founder picker 2026-11-30 "Forecast depth"): 13a pacing to target (won so far against where the quarter's days say it should be), the board as CSV, attainment over the last four quarters; 13b a deal's forecast category (commit, best case, pipeline, omitted) set by its rep with a reason from a fixed list — never free text (erasure) — and the moves shown with who, when and why; 13c the nightly record also keeps each open deal's amount, stage and close date, so stage-to-stage conversion is counted from it | The board shows pace and a download; a deal's category moves with its reason; a stage table shows how many deals that reached each stage went on |
| 13c | Forecast month split (F22.3; 0434) | A Commit or Best case can carry its split across the quarter's three months, adding up to the number; filled from the deals' close dates; shown when the number is opened |
| 14+ | Engage, CRM / API / MCP, agents: their own plan | — |
