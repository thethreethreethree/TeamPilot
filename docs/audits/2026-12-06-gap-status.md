# Gong gap status — 6 December 2026

Follows `2026-12-03-gap-recheck.md` (46 rows STILL OPEN). Every row below is checked against the git history on main
and the TBC records under `docs/tbc/`; a row is CLOSED only where a commit built it and `npm run check` passed.
Labels: [OBSERVED] from the record; [INFERRED] reasoned, basis stated.

## Closed since 3 December

| Row | What | Commit |
|---|---|---|
| F4.7 | Emails, messages and meetings logged from other tools; on the account, the deal panel, the read API, MCP; replies count against "gone quiet"; a meeting clears a missed booked call | 0be2c17, 7807373, 9b42653, 1589e1b, ab47e72, 24b7687 |
| F10.11 | Time per topic | 72725c0 |
| F10.14 | Door session stats | 73fda4b |
| F12.9 | Folder usage report (download) | 52ff526 |
| F13.11 | Saved, revisable documents | 62988a8 |
| F17.2 | Must-listen lessons | 6bc0d5a |
| F22.3 | Forecast month split | 78bb7ce |
| F24.1 | AI draft of a manual email step (auto email / LinkedIn stay PROPOSAL, Engage 00) | 8fccf49 |
| F24.3 | `{my_name}` / `{my_manager}`; CC/BCC the manager (threading not possible through a mail link) | b5b62eb, 6551154 |
| F24.6 | Sharing a personal flow | a7ef9a8 |
| F24.7 | Flows via API | 923ca34 |
| F27.1 | Agent catalogue (9 templates) | 65ede6b |
| F27.4 | Agents add contacts to a flow | 8b8b5aa |
| F27.8 | Company instructions in the assistant's prompt library (tools/MCP inside a skill not built: F32.5 open) | ff42e3c |
| F31.1 | Calls API filters and one call | 5a88f7f |
| F31.3 | Coaching API | a85d937 |
| F31.4 | Meetings API (next call) | a7e9ddb |
| F34.2 | API reference, drift-tested | e3a3eed |
| F8.3 | Speaker-to-contact by name, confirmed by a person (E33) | dbf4b32 |
| F27.11 | Automation rules, checked against the teardown's four actions [OBSERVED]: webhook / Zapier on matching calls = an agent with a `tracker_heard` trigger and a `webhook` action (agentSchema.ts); auto-set private = hide by phrase (0337, hidePhrases.ts); auto-delete is not built on purpose, because §3.1.1 point 5 makes erasure the only path that may delete. Not covered: filters by rep, team or length on a call trigger (low value). In production nothing is SENT yet: /api/health reports webhooks=false (RSS_WEBHOOK_SIGNING_SECRET unset, OPEN.md 2026-11-25), so webhooks queue until the founder sets it [OBSERVED 2026-12-06] | existing; no new commit |

## Still open, and why

| Row | Why it is open | Needs |
|---|---|---|
| F1.3, F1.6, F1.7 | SAML/OIDC SSO and SCIM need the Supabase SSO tier and an identity provider | Founder: plan + IdP |
| F1.10 | Phone sign-in needs an SMS provider | Founder: provider |
| F8.4 | Voice identification needs enrolled-voice matching on door audio (recorder change or server decoder) | Engineering, after the iPhone door check |
| F9.13 | Snippet download/embed: the stored file can't be cut server-side today | An audio cutter on the server |
| F20.14 | Single-visit sale record: open founder decision "where a closed door deal lives" | Founder decision |
| F22.1 | Boards per line of business: R12 stand-in | Founder decision |
| F24.2 | Recipient-time send windows only matter with automatic sending (PROPOSAL); contacts carry no time zone | Auto email decision |
| F24.4 | Editable rulesets: fixed rules today; editable ones change every flow's replay | Design pass |
| F24.9 | Import from Outreach/Salesloft: low value until asked | A customer asking |
| F26.3 | Admin reassign: every to-do belongs to a deal and a deal's rep never changes | Founder decision: deal transfer |
| F26.8 | Open/click/bounce tracking needs automatic sending | Auto email decision |
| F28.1 | Credits / metering of voice and realtime | Billing decision |
| F30.6 | Outlook add-in | Scope decision |
| F31.7, F32.2, F32.4 | OAuth apps and OAuth for MCP: "OAuth apps come later" (Engage 00-OPEN-DECISIONS row E7) | Founder go-ahead |
| F32.5 | MCP client inside agents (outside connections) | Design + founder go-ahead |
| F33.3, F33.4, F33.5 | Redaction in audio, health data, card data | Engineering + compliance advice (D11: no legal wording drafted here) |
| F33.7 | Bring-your-own-key encryption | Infrastructure decision |
| F33.8 | Domain/address exclusions: no participant emails without a calendar or bot (D12); phrase hide is built | Calendar/bot decision |
| F34.1 | Warehouse export: needs warehouse credentials per customer | A customer + their warehouse |

## Sweep: what counts as contact (after E28/E29)

Once other tools could log a customer's reply or a meeting (0438/0439), every place that reasoned about "last call"
was checked for whether it meant "last contact" [OBSERVED, grep of `lastCallAt` / `last_call_at` / `dealRisk(`]:

| Surface | Before | Now | Commit |
|---|---|---|---|
| Deal warnings (board, pipeline, nightly snapshots, drivers, gone-quiet agents) | call only | `lastContactAt` via `listProspects` | 9b42653, 1589e1b |
| Flow steps on Today | no notice | "a reply or meeting was logged" | 65f428d |
| Pipeline Ask | last call only; window by call | reply line; window by contact | 178028f |
| Accounts list | "No call in N days"; sorted by call | "No call or reply in N days"; sorted by contact | c9edd58 |
| MCP get_deal, public read API | — | activities + last reply / meeting | 24b7687, ab47e72 |
| Board and pipeline "Last call" columns | call | unchanged: they are labelled as calls and are correct | — |
| Deal brief | calls | unchanged by spec: every point cites a transcript line | — |

## Review of this session's work (E30–E36), after the sweep

| # | Finding | State |
|---|---|---|
| 1 | Manager-copy lookup (E30): a thrown read escaped and took the whole Engage list down; managers past the 200th read as "no manager" | Fixed, 2575ac6 |
| 2 | Erasure (§3.1.1): `rss_erase_sessions` blanked every contact ever linked to the erased calls, including one a person had taken off. Live probe on made-up rows: before 2 renamed, after 1. Production had 0 such rows and 0 erasures, so nobody was harmed [OBSERVED, read-only counts] | Fixed, migration 0442, applied |
| 3 | A contact linked to a call by mistake and then taken off stayed visible to anyone who can see that call (`contacts_select` checked any `call_contacts` row) | Fixed for calls: migration 0443, applied, probed as a signed-in user; "Not them" is now saved. The deal branch keeps the old shape on purpose: a contact removed from a deal can still be in an Engage flow on it |
| 4 | Draft route (E32) picked the newest call from the first 200 call links, unordered | Fixed: links read newest first (E32a) |

## Feature menus checked against the code (6 December)

Every DESIGNED row of the Engage and Revenue feature menus was checked against the code and retagged BUILT (with the commits) or
PARTIAL (with what is missing): Engage 21 built, 3 partial; Revenue 25 built, 7 partial; none unbuilt; the PROPOSAL rows still
unbuilt. One live defect found and fixed: the API keys panel's "API or download?" note sent people to the pipeline's Sources view,
which the founder took off the screen on 1 December (69f5060a); it now points at the Forecast view's Download CSV. Win/loss and
deal drivers are built but off the screen by that same decision ("data will decide").

## Review of this session's later work (R17a–R14b, E3a), 6 December

A code review of 43f67c1..d7b5660, each finding checked against the code before acting [OBSERVED unless marked]:

| # | Finding | State |
|---|---|---|
| 1 | 0446 rebuilt the stage-list check from 0371's text and dropped 0372's `stall_days` term, so a bad limit could be stored past the route | Fixed, 0448; probe: -5 and "abc" refused, 30 accepted |
| 2 | A stage saved before 0446 with a 57–60 character name gets an id of up to 65 characters, which the 60 cap refused, so the list could never be saved again | Fixed: ids up to 80 (route and 0448); probe: 65 accepted, 81 refused |
| 3 | A stage created after deals already carried its name got a random id, so those deals (production has 4 stage events and no list) were not in it and fell out on a rename | Fixed: a new stage takes "name:" + its name when free (withNewStageIds); probe: a deal staged before any list follows the rename |
| 4 | The brief panel and the steps route disagreed on the current brief when a deal's calls went back to an earlier set, so every step decision was refused in a loop | Fixed: one rule, currentDealBrief (the brief of the calls as they are now, else the newest, stale) |
| 5 | "Add as to-do" made the to-do before checking the step, so a step added in another tab got a duplicate | Fixed: the panel re-reads the step (new GET) first; two clicks in the same instant in two tabs can still both pass [INFERRED, narrow] |
| 6 | Practice tags grouped by name: tagging a new stage that reuses a renamed stage's old name replaced the renamed stage's tag | Fixed, 0448: grouped by the stage each tag meant; 0447's extra untag rows removed (they would now hit the new stage) |
| 7 | A newly written brief answered "no decisions" even if a racing request had saved some | Fixed: always read |
| 8 | Warning history flashed the previous deal's history on switching deals | Fixed: kept per deal |
| 9 | Ask read the deal or account record before checking the call count and the deep limit | Fixed: checks first |
| 10 | "The panel says the to-do was added when it failed" | Not a defect: addStep already stops when no to-do id comes back |
| 11 | A step's age uses the UTC day | Left: a day's drift at the 14-day line doesn't change the advice (R20b record) |

Not opened: PDFs, WhatsApp files, and the SYSTEM UPDATES*, ELOSTATE UPDATE* and Evidence Protocol folders.
