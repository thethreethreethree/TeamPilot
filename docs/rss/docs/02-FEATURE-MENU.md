# 02 — Feature menu

Every feature in the Remote Sales System, tagged:

- **SETTLED**: already in the live app, or you decided it (date given). Reused, not rebuilt.
- **DESIGNED**: from Part A of *Gong vs ELOSTATE: what it takes to match*, which you followed by
  asking for this build. It has schema, code and tests here.
- **BUILT (Phase N)** / **PARTIAL** / **NOT BUILT**: a DESIGNED row checked against the code on 2026-12-06 (each
  verdict rests on a page, route or cron that reaches the code; 3 spot-checked by hand). 59 built, 2 partial, 1 not
  built by the founder's own choice.
- **PROPOSAL**: not asked for. It is not in the schema, the tests or any requirement. It waits for
  your yes.

`Gong` gives the teardown ID and our status from the comparison (Have / Partial / Different / Lack).

## Phase 0 — Foundations

| Feature | Tag | Gong | Where |
|---|---|---|---|
| Reporting tree (`profiles.manager_id`), loop and company guard | BUILT (Phase 0) | F2.4 Partial | 0271, `access.ts` |
| Managers see only their reports, at any depth | BUILT (Phase 0) | F3.2 Partial | `rss_can_view_rep()`; policy switch is a Phase 0 step |
| Alerts go up the rep's manager chain, not to every manager | BUILT (Phase 0) | F16.1 / `notify.ts:7` | `managerChain()` |
| Reps can't re-score; managers re-score with a reason; old version archived | BUILT (Phase 0) | F15.15 Partial | `rescore.ts`, 0271 archive |
| Model and prompt version stored with every score | BUILT (Phase 0) | F15.8 gap | 0271 provenance |
| Sign-in attempts recorded; lockout rule | BUILT (Phase 0) (numbers D4) | F1.5 Lack | 0271, `lockout.ts` |
| AI cost ledger + admin-entered prices, vendor-only | BUILT (Phase 0) | F28.7 Partial | 0271, `cost.ts` |
| Points banked once per session | SETTLED (Sept 2026) | F19.1 Have | existing |

## Phase 1 — Remote capture

| Feature | Tag | Gong | Where |
|---|---|---|---|
| `phone` as a session context | BUILT (Phase 1) [INFERRED: remote includes phone] | — | 0272 |
| Outcome required to close a phone or video session | NOT BUILT (founder 2026-08-29: the outcome prompt is skippable; closeWithOutcome() has no caller) | F25.9 Partial | `closeWithOutcome()` |
| Processing stage chips (Uploading → Ready) | BUILT (Phase 1) | F6.6 Partial | `STAGE_CHIPS` |
| Closed list of failure / not-scored reasons, visible to managers | BUILT (Phase 1, 15a) | F5.9 Partial | 0272, `state.ts` |
| Explicit `TOO_LARGE` instead of a generic failure | BUILT (Phase 1) | F5.7 Partial | `state.ts` |
| Larger uploads for long calls | BUILT (Phase 1) (limit D16) | F6.3 Partial | route change, Phase 1 |
| Completion notice when an upload finishes processing | BUILT (Phase 1) | F6.3 Partial | in-app notification |
| Live session through the mic, file upload, Chrome extension | SETTLED | — | existing |

## Phase 2 — Remote session page

| Feature | Tag | Gong | Where |
|---|---|---|---|
| Player on the session page (not only the manager Recordings tab) | BUILT (Phase 2) | F9.2 Partial | UI |
| Talk-time lanes per speaker; tap a lane to hear only that speaker | BUILT (Phase 2) | F9.3 Lack, F9.2 | `talkTimeLanes()` |
| Talk ratio by **time** (beside today's word-based ratio) | BUILT (Phase 2) | F10.1 Different | `stats.ts` |
| Longest monologue, longest customer story, interactivity, patience, questions per hour | BUILT (Phase 2) | F10.2 Lack, F10.3–F10.6 | `stats.ts`, 0273 |
| Transcript search on the page; click any line to seek | BUILT (Phase 2) | F9.4 Partial | UI |
| Comment @mentions and visibility (everyone / named / only me) | BUILT (Phase 2) | F9.8 Partial | route change on 0259 |

## Phase 3 — Remote scoring

| Feature | Tag | Gong | Where |
|---|---|---|---|
| One active rubric per channel; remote caveat until a remote rubric exists | BUILT (Phase 3) (content D6) | F15.9 Partial | 0274, `rubric.ts` |
| N/A per rubric element, section rescaled | BUILT (Phase 3) | F15.5 Partial | `rescaleSection()` |
| Scoring floor | BUILT (Phase 3) (value D5) | F15.7 Partial | `scoringDecision()` |
| Keyword trackers (manager-made phrase lists), hits with timestamps | BUILT (Phase 3) | F11.1 Lack | 0274, `trackers.ts` |
| Tracker hits as session-list filters | BUILT (Phase 5) | F11.9 Partial | Phase 5 filters |
| Evidence quotes with jump-to-moment, overrides with a reason, disputes | SETTLED | F15.14, F15.20, F15.21 Have | existing |
| Dispute notifications to manager and rep | BUILT (0305) | F15.21 gap | 0305 |

## Phase 4 — Coaching loop

| Feature | Tag | Gong | Where |
|---|---|---|---|
| Request feedback from anyone above you, on your own session | BUILT (Phase 4, 26a: the rep picks anyone above them; their manager by default) | F16.1 Partial | 0275 |
| Request open/closed derived from later manager action | BUILT (Phase 4) | F16.4 Partial | `isRequestOpen()` |
| Listening tracked per manager, rep, session | BUILT (Phase 4) | F16.10 Lack | 0275 |
| What counts as feedback; what counts as listened | BUILT (Phase 4) (rules D8) | F16.2 Lack | `feedback.ts` |
| Coaching inbox columns: last feedback, last listened, overdue, open requests | BUILT (Phase 4, 26b) | F16.5 Partial | Coach Assessment |
| Inbox filters: no feedback yet; switch team (managers of managers) | BUILT (Phase 4) | F16.6 Partial | Coach Assessment |
| Coaching metrics per manager | BUILT (Phase 4, 14a) (counts D8) | F16.8 Lack | new page |
| Pattern "Mark as coached" with improving / stalled follow-up | SETTLED | F16.3 Different (ahead) | existing |
| Mark feedback given in person, per call (counts as feedback, answers a request) | BUILT (Phase 14a, 0415) | F16.3 Partial → match | 0415 |
| Coaching metrics: calls with a score changed, feedback given in person, phone/video filter | BUILT (Phase 14a, 0415) | F16.8 Partial | coaching-metrics |
| Learning resources on a low-scored element, shown on the call page | BUILT (Phase 14b, 0416) | F15.16 Partial | Phase 14b |
| Practice an upcoming call, built from the deal | BUILT (Phase 14c) | F17.12 Partial | Phase 14c |
| Skipped and failed calls report, by reason | BUILT (Phase 15a) | F5.9 Partial | Phase 15a |
| Share a call with a colleague, with a note | BUILT (Phase 15b) | F9.10 Partial | Phase 15b |
| A rep makes one call private | BUILT (Phase 15c, 0418) | F9.19 Partial | Phase 15c |
| Hashtags in call comments, searchable | BUILT (Phase 15d) | F9.8 Partial | Phase 15d |
| Call search: length, account/deal, comments, monologue/interactivity/patience | BUILT (Phase 16a) | F12.1 Partial | Phase 16a |
| Call search: by scorecard (rubric) | BUILT (Phase 16b) | F15.18 Partial | Phase 16b |
| Tracker window (first/last part of a call) and deal-stage scope | BUILT (Phase 16c, 0420) | F11.3 Partial | Phase 16c |
| Ready-made deal-board views (at risk, closing this month, overdue, next quarter, flagged) | BUILT (Phase 17a) | F20.13 Partial | Phase 17a |
| Adoption by deal (share of deals with a call where it was said) | BUILT (Phase 17b) | F18.1, F18.2 Partial | Phase 17b |
| Win rate of closed deals, said vs. not said, with counts | BUILT (Phase 17c) | F18.5 Partial | Phase 17c |
| Objection tracker: objection types per call, handled or not, weakest first | BUILT (Phase 18, 0421) | founder PDF 2026-12-01 | Phase 18 |
| Door session stats: time to first question, time to pitch, objections, close attempts; timed door transcripts | BUILT (Phase 25, 0431) | F10.14 | Phase 25 |
| Door player: play a door pitch's recording; tap a transcript time to jump there | BUILT (Phase 25c) | — | Phase 25 |
| Door conversation: Rep/Customer talk-time lanes, talk share by time, longest monologue, longest customer story, patience | BUILT (Phase 25d) | F9.3, F10.1, F10.2, F10.3, F10.5 | Phase 25 |

## Phase 5 — Find and reuse

| Feature | Tag | Gong | Where |
|---|---|---|---|
| Full-text transcript search across sessions | BUILT (Phase 5) | F12.1 Partial | index on the live transcript table |
| Filters: rep, channel, outcome, score range, element hit/missed, tracker, talk ratio, disputed | BUILT (Phase 5, 16) | F12.1 | session list |
| Saved searches (private) | BUILT (Phase 5) | F12.2 Lack | 0276 |
| Snippets | BUILT (Phase 5) | F9.13 Lack | 0276, `library.ts` (0280) |
| Library: personal and company folders; approved examples playable by peers | BUILT (Phase 5) | F12.5, F12.6, F9.10 | 0276 |
| Sales sessions in global search | BUILT (Phase 5) | F12.4 Partial | `/api/search` |
| Session list CSV export; audio and transcript download (managers) | BUILT (Phase 5) | F12.3, F9.15 | routes |

## Phase 6 — Follow-through

| Feature | Tag | Gong | Where |
|---|---|---|---|
| Callback to-dos from action items said in the call | BUILT (Phase 6) | F26.4 Partial | existing Tasks module |
| AI-suggested outcome beside the rep's own | BUILT (Phase 6) | F25.11 Lack | engine |
| Ask Coach: multi-turn, saved, clickable timestamp citations | BUILT (Phase 6) | F13.8, F13.9 Partial | engine + UI |
| Ask across several sessions | BUILT (Phase 6, 22a) | F13.13 Partial | engine |
| Follow-up email draft | **PROPOSAL** (D20) | F13.7 Lack | — |

## Phase 7 — Training

| Feature | Tag | Gong | Where |
|---|---|---|---|
| Stored, reusable scenarios (channel, difficulty, length, optional pass mark, from a real session) | BUILT (Phase 7) | F17.3 Partial | 0277 |
| Assignments with due dates | BUILT (Phase 7) | F17.10 Lack | 0277 |
| Manager notified on submission | BUILT (Phase 7) | F17.11 Lack | needs a new `manager_notifications` type |
| Follow-up chat after a practice attempt | BUILT (Phase 7) | F17.8 Lack | reuses Ask Coach |
| Voice role-play; scoring practice with the pitch rubric | SETTLED (D9, founder picker 2026-11-23: keep text role-play and the 0–100 focus score; revisit once the phone & video rubric has scored real calls) | F17.5, F17.6 | — |
| Practice kept out of points and scoreboards | SETTLED | F17.9 Have | existing |

## Phase 8 — Protection

| Feature | Tag | Gong | Where |
|---|---|---|---|
| Append-only audit log (override, delete, export, trim, re-score) | BUILT (Phase 8) | F31.5 Partial | 0278 |
| Retention setting per company | BUILT (Phase 8) (default D14) | F33.1 Partial | 0278 |
| Erasure requests by phone, email or client label | BUILT (Phase 8) | F33.6 Partial | 0278 |
| Trim a section out of a recording | BUILT (Phase 8) | F9.17 Lack | 0278 |
| Number redaction in the transcript (the audio isn't changed) | BUILT, on (D15) | F33.3 Lack | `redact.ts` |

## Phase 13 — Health-detail redaction

| Feature | Tag | Gong | Where |
|---|---|---|---|
| Per company, off by default: remove dates, ages, IDs, addresses, emails and links, professions from new lines | BUILT (Phase 13) (founder picker 2026-11-29) | F33.4 | 0404, Protection |
| Names and medical conditions (needs a model pass per line) | PROPOSAL (cost and accuracy; not built) | F33.4 | — |

## Phase 12 — AI usage meter

| Feature | Tag | Gong | Where |
|---|---|---|---|
| By month, per feature: AI calls, tokens read/written, audio minutes — company admins | BUILT (Phase 12) (founder picker 2026-11-29) | F28.1 | 0403, Protection |
| Prices, credits, quotas, blocking when credits run out | PROPOSAL (pricing is the founder's) | F11.6 F14.3 F28.2–F28.6 | — |

## Phase 11 — Score visibility

| Feature | Tag | Gong | Where |
|---|---|---|---|
| Per scorecard: who sees its results (rep + managers · everyone · managers and above · admins only); the default is today's rule | BUILT (Phase 11) (founder picker 2026-11-29) | F15.12 | 0401, scorecard settings |
| A restricted result carries a badge saying who can see it | BUILT (Phase 11) | F15.12 | score panel |
| Per-call override of visibility by a manual scorer | PROPOSAL (not built: no separate manual score) | F15.12 | — |

## Phase 10 — Share with customers

| Feature | Tag | Gong | Where |
|---|---|---|---|
| Share a call or clip with a customer by link (expiry, revoke, token hashed), signed-out page with transcript and audio; a hidden or erased call can't be shared | BUILT (Phase 10; switched off (D11)) , off (D11) | F9.11 Lack | 0399, `/share#<token>` |
| Views of a shared link counted for the rep (how many, last) — no viewer details kept | BUILT (Phase 10; switched off (D11)) , off (D11) | F9.12 Lack | 0399 |

## Phase 10b — Call embeds

| Feature | Tag | Gong | Where |
|---|---|---|---|
| Player-only link with an embed code (whole recording; untrimmed calls only) | BUILT (Phase 10b; switched off (D11)) , off (D11) | F9.14 | 0405, `/embed#<token>` |
| Internal embed for signed-in, allowed viewers; "Open in EloState" where a site can't pass the sign-in | BUILT (Phase 10b; switched off (D11)) , off (D11) | F9.14 | `/embed/call/[id]` |

## Phase 9 — Reach

| Feature | Tag | Gong | Where |
|---|---|---|---|
| Signed webhooks: session.scored, session.closed, deal.closed | BUILT (Phase 9; needs RSS_WEBHOOK_SIGNING_SECRET) | F31.8 Lack | 0279, `webhooks.ts` |
| Google and Microsoft sign-in | BUILT (Phase 9; needs NEXT_PUBLIC_AUTH_PROVIDERS + Supabase setup) | F1.2 Lack | Supabase OAuth |
| Bulk team upload with managers (CSV) | BUILT (Phase 9) | F2.8 Lack | route |
