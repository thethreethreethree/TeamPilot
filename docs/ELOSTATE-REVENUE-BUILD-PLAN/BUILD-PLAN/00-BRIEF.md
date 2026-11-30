# EloState revenue stack — brief

> This is the brief, not the method. The method is BUILD-STARTER plus this repo's TBC protocol. The agent must not invent an answer to anything left blank. Nothing is deleted: unanswered items read `NOT DECIDED`, so the gap stays visible.

1. **What is being built:** the revenue stack that makes EloState compete with Gong: accounts, deals, warnings, playbooks, AI deal review, win/loss, ask-anything and forecast, on top of the calls and coaching already built.
2. **Entities and lifecycle:** see `docs/01-SCOPE.md`. Account, contact, deal (= prospect), stage, warning, playbook note, forecast submission.
3. **Who uses it:** reps (their own deals), managers (their tree), admins (stages, thresholds, playbooks).
4. **Brand:** the app's own tokens (`docs/BRAND.md`). Gong supplies function and layout only.
5. **Reference material:** `reference/README.md`.
6. **Real content:** none to supply. Every number comes from the company's own calls and deals.
7. **Data that already exists:** live `remote_prospects` with its events, calls and tasks, which are backfilled into accounts (Phase 1).
8. **Deployment:** Vercel, `db:apply`, cron (`docs/08`).
9. **Hard constraints:**
   - append-only (§3.1);
   - erasure through its single door (§3.1.1);
   - tree RLS;
   - nothing shown below its data minimum (§3.2);
   - no CRM or email assumed (R2, R7).
10. **What "done" means:** a manager runs a pipeline review in EloState alone. Deals with accounts, contacts, warnings and validated playbook notes; the account timelines; the forecast with its accuracy.

## Decisions log
| Date | Decision | Chosen | Why |
|---|---|---|---|
| 2026-11-27 | What to build to compete with Gong | The revenue stack the remote sales plan set aside | Founder: "I WANT YOU TO BUILD A SYSTEM COMPETITIVE TO GONG" |
| 2026-11-27 | Order | Deals + accounts first, then ask-anything, forecast, Engage, CRM / API / MCP, agents | Founder picker |
| 2026-11-27 | Forecast notes | Not taken (0381) | Free text erasure can't reach (review) |
| 2026-11-27 | A saved view's search text | Not kept (0388); the view keeps its filters | A search is usually a name, and a saved one would outlive erasure (erasure audit of 0370–0387) |
| 2026-11-27 | Targets (F23.4) | Team quarterly revenue targets on the forecast board; no targets on other metrics (no metric builder stays) | Founder picker (recommended) |
| 2026-11-27 | Topic sections (F11.11) | On request per call | Founder picker (recommended) |
| 2026-11-27 | Share a personal folder (F12.8) | Managers only (today's rule) | Founder picker (recommended) |
| 2026-11-27 | Next batch after the Gong P3 audit | Deal-flow batch: field history (F23.11), forecast due day and reminder (F22.4) here; meeting-prep trigger (F13.6) in the Engage plan E11 | Founder picker: "Deal-flow batch (Recommended)" |
| 2026-11-28 | F26.6 recommended contacts | From our own calls only (call_contacts), not an enrichment partner | Gong's uses enrichment; ours needs no outside service and claims nothing it didn't hear |
| 2026-11-28 | Several owners and splits (R9, F20.12) | Splits for attribution (whole %, 2–5 people incl. the rep; rep or their manager sets); access unchanged | Founder picker: "Deal splits (Recommended)" |
| 2026-11-28 | Co-owners and deal access | A co-owner opens the deals they co-own, read only; their board counts their share | Founder picker: "Co-owners see deals they co-own (Recommended)" |
| 2026-11-28 | Splits in win/loss, drivers, totals | Your pipeline totals by share; win/loss and drivers unchanged (they count deals, which a split doesn't divide) | Founder picker: "Splits in win/loss & drivers (Recommended)"; read of winLoss.ts and drivers.ts |
| 2026-11-28 | Sandbox company (F2.9) | A flagged company seeded by an operator script; the seed refuses a real company; the founder runs it with the admin email | Founder picker: "Sandbox company (Recommended)"; §3.4 |
| 2026-11-30 | Win/loss minimum (R6) | 5 closed deals per row, each row saying how many it rests on — the code since phase 4, now the record | Founder picker: "Keep 5 per row; record it (Recommended)" |
| 2026-11-30 | Warning thresholds (R4) | Company settings, as R4 said (0407; the board's Warning limits; managers and admins); defaults unchanged | Founder picker: "Fix what the scan caught (Recommended)" |
| 2026-11-30 | Account depth (F13.4, F21.1, F21.2, F12.4) | Phase 12: timeline filters, a stored cited account brief erased with its calls, saved tabs on the accounts list, global search over accounts/deals/contacts; no free-text notes | Founder picker: "Account depth (Recommended)" |
| 2026-11-30 | Forecast depth (F22.5, F22.6, F22.9, F23.7) | Phase 13: pacing, CSV, attainment over quarters; per-deal forecast categories with fixed-list reasons; deal amounts and stages in the nightly record; stage conversion | Founder picker: "Forecast depth (Recommended)" |

## Open questions
| # | Question | Blocks |
|---|---|---|
| R1–R12 | see `docs/00-OPEN-DECISIONS.md` | none block Phase 1 |
