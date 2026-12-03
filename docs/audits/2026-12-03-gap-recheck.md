# Gong gap list — re-checked against the code, 2026-12-03

Why: the 2026-11-30 gap scan (`docs/audits/2026-11-30-gong-gap-scan.md`) was used to pick phases after phases 14–19
had closed many of its rows. Twice on 2026-12-03 a phase was picked from it that was already built (Phase 20's first
pick — F15.16/F16.3/F16.8, built in Phase 14 — and "Forecast depth" — F22.5/F22.9, built in revenue Phases 13a/13c).
This file re-checks every PARTIAL/MISSING row of that scan against the code as of commit cbc8132. The 11-30 file is
left as it was (it is the record of that day); phases are now picked from this one.

Method: three read-only searches, one per third of the scan, each row given a verdict with a file:line or the search
terms that came back empty. CLOSED = the missing piece exists now. STILL OPEN = searched, not there. DECIDED = a
recorded decision not to build it.

## Rows F1.3 – F11.2 (scan lines 8–165)

CLOSED 4 · STILL OPEN 11 · DECIDED 7

| F-id | Row | Verdict | Evidence |
|---|---|---|---|
| F1.3 | SAML SSO and OIDC | STILL OPEN (needs Supabase SSO tier + an IdP) | no signInWithSSO/saml/oidc in src, scripts, migrations |
| F1.6 | IdP provisioning (SCIM) | STILL OPEN (depends on F1.3) | no scim anywhere |
| F1.7 | Group-based assignments | STILL OPEN (depends on F1.6) | none |
| F1.10 | Phone-first sign-in | STILL OPEN (needs an SMS provider) | no signInWithOtp phone |
| F3.2 | Call access scopes | DECIDED | rss 00-OPEN-DECISIONS.md:137 fixed roles |
| F3.4 | Area scopes | DECIDED | same |
| F3.5 | Action permissions | DECIDED | same |
| F4.5 | Unrecorded meetings as activity | DECIDED | R7 / D12; ics.ts is export only |
| F4.7 | Digital interactions | STILL OPEN | v1 POST routes are calls and finalize only |
| F5.6 | Scheduled recording | DECIDED | D12 meeting bot |
| F5.9 | Skip codes | CLOSED | skippedCalls.ts (Phase 15a) |
| F8.3 | Speaker-to-person matching | STILL OPEN | [id]/contacts is manual; no speaker→contact link |
| F8.4 | Voice identification | STILL OPEN | no opt-in / rolling samples / re-analysis |
| F9.8 | Hashtags | CLOSED | commentTags.ts (Phase 15d) |
| F9.10 | Share internally | CLOSED | [id]/share-colleague (Phase 15b) |
| F9.13 | Snippet download/embed | STILL OPEN | shareLinks.ts:41 "the file can't be cut" |
| F9.18 | Whole-call delete | DECIDED (route comment only) | delete-recording/route.ts:23-25 |
| F9.19 | Set a call private | CLOSED | 0418, 0419, [id]/private |
| F10.11 | Time per topic | STILL OPEN | no topic durations |
| F10.13 | Top-performer recommendations | DECIDED | 04-CONVERSATION-METRICS.md:24-29 |
| F10.14 | Door session stats | STILL OPEN | no time-to-pitch / close-attempt counts |
| F11.2 | Question-based AI trackers | STILL OPEN | smartTrackers.ts examples only; no similar-tracker warning |

## Rows F11.3 – F21.1 (scan lines 166–274)

CLOSED 16 · STILL OPEN 5 · DECIDED 4

| F-id | Row | Verdict | Evidence |
|---|---|---|---|
| F11.3 | Tracker scope | DECIDED (window + stages CLOSED, 0420; participant filter needs invites) | 07-BUILD-ORDER.md Phase 16 |
| F11.7 | Pre-built trackers | CLOSED | 0423, trackerPack.ts |
| F12.1 | Call search filters | CLOSED | search.ts:48-60 |
| F12.4 | Global search | CLOSED | api/search/route.ts:85-88 |
| F12.9 | Folder usage report | STILL OPEN | on-screen count only (library/route.ts:187, "a count only, never who"); no download |
| F13.4 | Briefs | DECIDED (account brief CLOSED, 0409; contact brief "later") | revenue 02-FEATURE-MENU.md:37 |
| F13.10 | Files / saved search as Ask context | STILL OPEN | ask route takes sessionIds only |
| F13.11 | Saved, revisable documents | STILL OPEN | battlecard.ts stores nothing; no table |
| F14.1 | Theme analysis | CLOSED | 0424 |
| F14.2 | On tracker-flagged calls | CLOSED | themes route trackerId |
| F14.5 | Shared analysis list | CLOSED | 0424 |
| F15.5 | Mandatory / N/A | DECIDED | D7 |
| F15.16 | Learning resources on low scores | CLOSED | 0416, PitchScorePanel.tsx:209 |
| F15.18 | Scorecard filter in search | CLOSED | search.ts:61-62 |
| F16.3 | Mark feedback given | CLOSED | 0415, [id]/feedback-mark |
| F16.8 | Coaching metrics per manager | CLOSED ("calls attended" waits on attendance) | coaching-metrics/route.ts |
| F16.11 | Monthly coaching email | DECIDED | D10 in-app only |
| F17.2 | Mandatory-watch lessons | STILL OPEN | 0359:7 links never embedded; no watch tracking |
| F17.12 | Dry run for a meeting | CLOSED | dealDryRun.ts, prospects/[pid]/dry-run |
| F18.1 | Initiative board by deal | CLOSED | AdoptionBoard.tsx:64-67 |
| F18.2 | Deal-based adoption | CLOSED | adoption-board route basis=deals |
| F18.5 | Adoption vs outcomes | CLOSED | AdoptionBoard.tsx:113-114 |
| F20.13 | Board recipes | CLOSED | dealBoard.ts:122-128 |
| F20.14 | Single-visit sale record | STILL OPEN | coaching_sessions has outcome + deal_value only |
| F21.1 | Account boards | CLOSED | 0410 account list views |

## Rows F21.2 – F34.2 (scan lines 275–394)

CLOSED 7 · STILL OPEN 30 · DECIDED 7. Several STILL OPEN rows wait on a recorded stand-in rather than being free to
build: F22.1 (R12), F24.4 (E2), F24.2 and F26.8 (E1 manual sending), F33.3 (OPEN.md).

| F-id | Row | Verdict | Evidence |
|---|---|---|---|
| F21.2 | Account panel | CLOSED (free-text notes DECIDED: erasure) | RemoteAccount.tsx:76 filter; 0409 brief; revenue 07-BUILD-ORDER.md:19 |
| F22.1 | Boards per line of business | STILL OPEN (R12 stand-in) | revenue 00-OPEN-DECISIONS.md:18 |
| F22.3 | Submit with note | STILL OPEN: monthly split (note DECIDED, 0381:13) | no month split in forecast.ts / ForecastBoard.tsx |
| F22.5 | Weekly snapshot | CLOSED | 0413; revenue/daily.ts:48 |
| F22.6 | Category movement | CLOSED | 0412; dealCategory.ts:25 |
| F22.9 | Forecast analytics | CLOSED | forecast.ts:119 pace(); ForecastBoard.tsx:249-270 CSV |
| F23.5 | List views | DECIDED | rss 00-OPEN-DECISIONS.md:144 |
| F23.7 | Attainment/funnel widgets | CLOSED | stageConversion.ts; ForecastBoard.tsx:356 |
| F24.1 | Flow step types | STILL OPEN (AI nudge drafts; auto email/LinkedIn are E1/E5) | flows.ts |
| F24.2 | Send window / recipient TZ | STILL OPEN (matters after E1) | flows.ts, 0377 |
| F24.3 | CC/BCC, {my_manager} | STILL OPEN | RemoteEngage.tsx, engage/ |
| F24.4 | Rulesets | STILL OPEN (E2: "a ruleset table later") | flows.ts:47 |
| F24.6 | Sharing a personal flow | STILL OPEN | engage/flows/route.ts |
| F24.7 | Flows via API (assign) | STILL OPEN | v1/flows GET only; 0378 scopes read/mcp |
| F24.9 | Import from Outreach/Salesloft | STILL OPEN (low value until asked) | none |
| F26.3 | To-dos | STILL OPEN: admin reassign only (snooze + one list CLOSED, Phase 20) | 0425; day/route.ts |
| F26.8 | Open/click/bounce | STILL OPEN (E1 manual sending) | engage 00-OPEN-DECISIONS.md |
| F26.9 | Flow analytics | CLOSED | engage/stats/steps (Phase 20c) |
| F27.1 | Agent catalogue | STILL OPEN | agentTemplates.ts 6 templates |
| F27.4 | Agent "add to flow" / prompt action | STILL OPEN | agentSchema.ts:20-26 |
| F27.8 | Skills | STILL OPEN | promptLibrary.ts:13 |
| F27.11 | Filter-driven automation rules | STILL OPEN | webhooks.ts |
| F28.1 | Credits / TTS + realtime metering | STILL OPEN | usageLedger.ts |
| F29.1–F29.4 | CRM association | DECIDED | revenue R2 |
| F30.1, F30.3 | Notification prefs / digests | DECIDED | D10 |
| F30.6 | Extension / Outlook add-in features | STILL OPEN | extension-sales/*.js |
| F31.1 | Calls API filters/detail | STILL OPEN | publicApiRead.ts |
| F31.3 | Settings/library/coaching APIs | STILL OPEN | src/app/api/v1 |
| F31.4 | Meetings API | STILL OPEN | v1 write is call upload only |
| F32.2, F32.4 | MCP OAuth registration / clients | STILL OPEN | bearer key only |
| F32.5 | MCP client in agents | STILL OPEN | none |
| F33.2 | Library exemption from retention | CLOSED | recording-purge-cron/route.ts:84-88 |
| F33.3 | Numeric redaction in audio | STILL OPEN | redact.ts text only |
| F33.4 | PHI redaction (names, conditions) | STILL OPEN | redactHealth.ts:8 |
| F33.5 | PCI scope | STILL OPEN | none |
| F33.7 | BYOK | STILL OPEN | none |
| F33.8 | Domain exclusions / auto-private | STILL OPEN | hidePhrases.ts |
| F34.1 | Warehouse export | STILL OPEN | none |
| F34.2 | API reference docs | STILL OPEN | none |

## Totals

Of 88 rows open on 2026-11-30: CLOSED 27 · STILL OPEN 46 · DECIDED 18 (three rows split, counted by their open part).
Phases are picked from the STILL OPEN rows here. Next: F11.2 (founder picker 2026-12-03 "Question trackers").
