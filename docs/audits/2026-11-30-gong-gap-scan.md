# Gong vs EloState gap list — 2026-11-30

Repo HEAD bbe45fc4. Baseline was gong-vs-elostate-comparison.json @0214913 (~400 commits stale). Each row verified in code by grep/ls.

## Counts

BUILT | PARTIAL | DECIDED-NOT-BUILT | BLOCKED | MISSING | N/A | total
143 | 82 | 69 | 42 | 9 | 1 | 346

## Per module

Module | BUILT | PARTIAL | DECIDED-NOT-BUILT | BLOCKED | MISSING | N/A | total
---|---|---|---|---|---|---|---
M1 Identity, sign-in & provisioning | 1 | 0 | 0 | 5 | 4 | 0 | 10
M2 Company structure: workspaces, teams, seats | 3 | 0 | 5 | 1 | 0 | 0 | 9
M3 Permission profiles & data access | 1 | 3 | 6 | 0 | 0 | 0 | 10
M4 Email & calendar capture | 0 | 1 | 4 | 1 | 1 | 0 | 7
M5 Web-conference recording | 2 | 2 | 6 | 1 | 0 | 0 | 11
M6 Telephony, dialer imports, mobile & uploads | 5 | 0 | 4 | 1 | 0 | 0 | 10
M7 Recording consent | 0 | 0 | 3 | 6 | 0 | 0 | 9
M8 Transcription, speakers & language | 3 | 2 | 4 | 1 | 0 | 0 | 10
M9 Call page, player & collaboration | 12 | 5 | 0 | 3 | 0 | 0 | 20
M10 Interaction stats & team insights | 10 | 3 | 0 | 1 | 0 | 0 | 14
M11 Trackers & topics | 6 | 3 | 1 | 2 | 0 | 0 | 12
M12 Search, library & streams | 5 | 3 | 1 | 0 | 0 | 0 | 9
M13 AI summaries, briefs, follow-ups & Gong Assistant | 10 | 3 | 0 | 0 | 0 | 0 | 13
M14 Theme Spotter & market insights | 2 | 3 | 0 | 1 | 0 | 0 | 6
M15 Scorecards & AI Call Reviewer | 12 | 3 | 5 | 1 | 0 | 0 | 21
M16 Feedback, coaching inbox & coaching metrics | 9 | 3 | 0 | 0 | 0 | 0 | 12
M17 AI Trainer, role-play & lessons | 9 | 2 | 3 | 0 | 0 | 0 | 14
M18 Initiatives & adoption tracking | 2 | 3 | 0 | 0 | 0 | 0 | 5
M19 Gamification (absent in Gong) | 4 | 0 | 0 | 0 | 0 | 0 | 4
M20 Deals & pipeline intelligence | 9 | 2 | 3 | 0 | 0 | 0 | 14
M21 Accounts | 2 | 2 | 2 | 0 | 0 | 0 | 6
M22 Forecast | 3 | 5 | 1 | 0 | 0 | 0 | 9
M23 Dashboards, metrics & targets | 4 | 2 | 5 | 0 | 0 | 0 | 11
M24 Engage flows & rulesets | 1 | 6 | 1 | 0 | 1 | 0 | 9
M25 Dialer & call outcomes | 4 | 0 | 7 | 1 | 0 | 0 | 12
M26 Engage email, to-dos, enrichment & analytics | 4 | 3 | 1 | 2 | 0 | 0 | 10
M27 Agents, skills & automations | 7 | 4 | 0 | 1 | 0 | 0 | 12
M28 Credits & AI usage metering | 1 | 1 | 0 | 5 | 0 | 0 | 7
M29 CRM integration & activity association | 1 | 4 | 4 | 0 | 0 | 0 | 9
M30 Notifications & work surfaces | 2 | 3 | 2 | 2 | 0 | 0 | 9
M31 Public API & webhooks | 4 | 2 | 1 | 1 | 1 | 0 | 9
M32 MCP server & client | 1 | 2 | 0 | 2 | 1 | 0 | 6
M33 Security, privacy, retention & redaction | 3 | 6 | 0 | 1 | 0 | 0 | 10
M34 Data Cloud & warehouse export | 1 | 1 | 0 | 0 | 1 | 0 | 3
M35 Commercial model | 0 | 0 | 0 | 3 | 0 | 1 | 4

## Per feature

id | name | status | evidence | note
---|---|---|---|---
F1.1 | Email and password sign-in | BUILT | src/app/api/auth/sign-in/route.ts; src/components/settings/ChangePasswordPanel.tsx | No 2-week session cap (supabase/config.toml timebox commented). MFA since 293b3abb
F1.2 | Google, Microsoft, Salesforce sign-in | BLOCKED | code done: src/components/auth/OAuthButtons.tsx, src/app/auth/callback/route.ts; OPEN.md:653 | Providers in Supabase + NEXT_PUBLIC_AUTH_PROVIDERS. No Salesforce
F1.3 | SAML SSO and OIDC | MISSING | no signInWithSSO/saml in src | Supabase SSO + admin screen + domain routing on /login. M. Needs Supabase SSO tier + an IdP
F1.4 | Mixed sign-in methods per company | BLOCKED | OPEN.md:666 (after F1.2 live) | No per-company allowed-methods setting
F1.5 | Account lockout | BLOCKED | code done: src/lib/coach/remote/lockout.ts, sign-in/route.ts:81 (D4 5/60/60); OPEN.md:653 | Bypassable via direct Supabase call until CAPTCHA/password hook
F1.6 | IdP provisioning (SCIM) | MISSING | none | SCIM 2.0 endpoint mapping manager_id, deactivation. L. Depends on F1.3
F1.7 | Group-based assignments | MISSING | none | Map IdP groups to role/module. M. Depends on F1.6
F1.8 | Multiple emails per person | BLOCKED | OPEN.md:666 (later) | No alias table
F1.9 | Sign in to several companies | BLOCKED | OPEN.md:698 (founder decision) | profiles.company_id single-valued
F1.10 | Phone-first sign-in | MISSING | no signInWithOtp phone | Supabase phone OTP. S-M. Needs an SMS provider configured
F2.1 | Workspaces | DECIDED-NOT-BUILT | docs/rss/docs/00-OPEN-DECISIONS.md:137 | Company is the only scope
F2.2 | Everyone opens every workspace | DECIDED-NOT-BUILT | rss 00-OPEN-DECISIONS.md:137 | —
F2.3 | Move calls between workspaces | DECIDED-NOT-BUILT | rss 00-OPEN-DECISIONS.md:137 | —
F2.4 | Team hierarchy from manager field | BUILT | supabase/migrations/0272_rss_p0_foundations.sql; 0273_rss_p0_tree_switch.sql; src/lib/coach/remote/access.ts | —
F2.5 | Core + application seats | DECIDED-NOT-BUILT | rss 00-OPEN-DECISIONS.md:137 (seats wait for billing) | —
F2.6 | Free Collaborator users | DECIDED-NOT-BUILT | rss 00-OPEN-DECISIONS.md:137 | Stand-ins: call grants 0336, mentions 0293
F2.7 | Self-serve seat purchase | BLOCKED | rss 00-OPEN-DECISIONS.md:137 + pricing | No billing
F2.8 | Bulk team changes by CSV | BUILT | src/app/api/team/import/route.ts; src/lib/team/teamCsv.ts | Add / manager / remove
F2.9 | Sandbox instance | BUILT | supabase/migrations/0397_sandbox_company.sql; scripts/sandbox/seed.mjs | Founder still runs the seed (OPEN.md:731)
F3.1 | Named permission profiles | DECIDED-NOT-BUILT | rss 00-OPEN-DECISIONS.md:137 (fixed roles) | —
F3.2 | Call access scopes | PARTIAL | 0273 tree + 0336 grants | No team/specific-team/account scopes (editor decided against)
F3.3 | Email access scopes | DECIDED-NOT-BUILT | revenue 00-OPEN-DECISIONS.md:13 (R7) | No email
F3.4 | Deals/coaching/insights/forecast scopes | PARTIAL | src/lib/coach/remote/teamScope.ts; 0376 tree | One own+tree rule everywhere; per-area ladder decided against
F3.5 | Action permissions | PARTIAL | [id]/trim, /download, /share-links routes; D3 | Fixed by role; per-user toggles decided against
F3.6 | Page access permissions | DECIDED-NOT-BUILT | rss 00-OPEN-DECISIONS.md:137 | —
F3.7 | Business admin permissions | DECIDED-NOT-BUILT | rss 00-OPEN-DECISIONS.md:137 | —
F3.8 | Per-call access grants | BUILT | supabase/migrations/0336_call_access_grants.sql; src/lib/coach/remote/callGrants.ts | —
F3.9 | Seat-gated permissions | DECIDED-NOT-BUILT | rss 00-OPEN-DECISIONS.md:137 | —
F3.10 | Account-based permissions | DECIDED-NOT-BUILT | revenue 00-OPEN-DECISIONS.md:17 (R11) | —
F4.1 | Calendar scan to schedule recordings | DECIDED-NOT-BUILT | rss 00-OPEN-DECISIONS.md:131 (D12) | calendar.ts is a week view, not a scan
F4.2 | Company/user calendar+mail connection | DECIDED-NOT-BUILT | revenue R7; rss D12 | —
F4.3 | Email import | DECIDED-NOT-BUILT | revenue 00-OPEN-DECISIONS.md:13 (R7) | —
F4.4 | Internal-domain list / email exclusions | BLOCKED | OPEN.md:663-664 (no participant emails) | —
F4.5 | Unrecorded meetings count as activity | PARTIAL | src/lib/coach/remote/calendar.ts | Booked next calls only; no imported meetings (R7/D12)
F4.6 | SMS and LinkedIn capture | DECIDED-NOT-BUILT | revenue R7; engage E5 | —
F4.7 | Digital interactions | MISSING | v1 API read-only except calls | POST /api/v1/activities (new write scope) into account/deal timeline. M. Deps 0378 keys, 0370 accounts
F5.1 | Recording bot | DECIDED-NOT-BUILT | rss 00-OPEN-DECISIONS.md:25 (D12) | —
F5.2 | Native Zoom import | DECIDED-NOT-BUILT | rss D12 | —
F5.3 | Supported providers | DECIDED-NOT-BUILT | rss D12 | —
F5.4 | Company recording rules | DECIDED-NOT-BUILT | rss D12 | D5 scoring floor is the closest
F5.5 | Per-member data capture setting | DECIDED-NOT-BUILT | rss D12 | —
F5.6 | Record now / scheduled recording | PARTIAL | src/components/sales-coach/LiveCoachingPanel.tsx | Scheduled/URL recording needs a bot (D12)
F5.7 | Six-hour cap | BUILT | src/lib/coach/v5/callCap.ts | Live only; uploads capped by size not length; no TOO_LONG code
F5.8 | Call owner resolution | BUILT | src/lib/api/publicApiUpload.ts (rep named); session agent_id | —
F5.9 | Skip codes | PARTIAL | src/lib/coach/remote/session/state.ts:40 FAILURE_REASONS | No company-wide skipped/failed report
F5.10 | Leave if no company participant | BLOCKED | OPEN.md:664 (bot, D12) | —
F5.11 | Live insights inside Zoom | DECIDED-NOT-BUILT | rss D12 | In-app live cues instead
F6.1 | Telephony API import | DECIDED-NOT-BUILT | rss 00-OPEN-DECISIONS.md:26 (D13) | —
F6.2 | Import via Salesforce activities | DECIDED-NOT-BUILT | revenue R2 | —
F6.3 | Manual file upload | BUILT | src/app/api/coach/sales-session/[id]/upload-recording/route.ts | 100 MB (D16)
F6.4 | In-person recording on mobile | BUILT | src/components/sales-coach/doorlog/useDoorRecorder.ts | No pause
F6.5 | Background recording indicator | BLOCKED | OPEN.md:666 (mobile repo) | —
F6.6 | Recents with status | BUILT | src/components/sales-coach/StageChips.tsx | —
F6.7 | Outcomes after mobile recording | BUILT | src/components/sales-coach/doorlog/DoorLog.tsx | —
F6.8 | Gong Connect mobile calls | DECIDED-NOT-BUILT | rss D13; engage E4 | —
F6.9 | Create call via API with media | BUILT | src/app/api/v1/calls/route.ts; 0387_api_upload_scope.sql | Untried with a real key (OPEN.md:659)
F6.10 | Offline-safe recording | DECIDED-NOT-BUILT | src/lib/coach/doorlog/offlineQueue.ts:11 (withheld 2026-08-18) | Queue built, dormant
F7.1 | Consent profiles by team | BLOCKED | rss D11 | Per-call rep confirmation exists ([id]/consent)
F7.2 | Audio announcement | BLOCKED | rss D11 | —
F7.3 | Hosted consent page | BLOCKED | OPEN.md:698 (D11) | —
F7.4 | Join without recording | BLOCKED | OPEN.md:698 (D11) | —
F7.5 | Pre-call recording email | BLOCKED | D11 + D12 + E1 | —
F7.6 | Dynamic vs static meeting links | DECIDED-NOT-BUILT | rss D12 | —
F7.7 | Opt-out rate reporting | BLOCKED | OPEN.md:698 (D11) | —
F7.8 | Recording restrictions (dialer) | DECIDED-NOT-BUILT | engage E4; D13 | —
F7.9 | Consent for in-person sessions | DECIDED-NOT-BUILT | docs/tbc/2026-08-18-macro-mode/closure.md:29 | Remote has rep confirmation (RecordingConsent.tsx)
F8.1 | Transcription | BUILT | src/lib/coach/v5/transcribeUpload.ts | —
F8.2 | Diarization by recording type | BLOCKED | OPEN.md:665 | 2 clusters only
F8.3 | Speaker-to-person matching | PARTIAL | src/components/remote-sales/PickYourVoice.tsx | Customer speaker not linked to a contact automatically
F8.4 | Voice identification | PARTIAL | src/components/sales-coach/VoiceEnrollment.tsx | No opt-in/rolling samples/re-analysis
F8.5 | Rename speakers | BUILT | supabase/migrations/0343_call_speaker_names.sql | Two speakers
F8.6 | 70+ languages | DECIDED-NOT-BUILT | rss D17 | —
F8.7 | English-only features | DECIDED-NOT-BUILT | rss D17 | Whole product English
F8.8 | AI translation | DECIDED-NOT-BUILT | rss 00-OPEN-DECISIONS.md:143 | —
F8.9 | Custom vocabulary | BUILT | src/lib/coach/remote/vocabulary.ts; 0354 | Reapply to past calls on request
F8.10 | UI language | DECIDED-NOT-BUILT | rss 00-OPEN-DECISIONS.md:143 | —
F9.1 | Processing state on call page | BUILT | src/components/sales-coach/StageChips.tsx | —
F9.2 | Player with speaker isolation | BUILT | src/components/sales-coach/RemoteCallPanel.tsx | —
F9.3 | Talk-time bar | BUILT | src/components/sales-coach/RemoteCallPanel.tsx:527 | —
F9.4 | Transcript panel with search | BUILT | src/components/sales-coach/SessionTranscript.tsx | —
F9.5 | AI outline | BUILT | src/components/remote-sales/TopicSections.tsx | On request; no per-section summary
F9.6 | Call info / points of interest | BUILT | src/app/api/coach/remote/[id]/stats/route.ts | Lists, not timeline markers
F9.7 | Rename call | BUILT | src/components/remote-sales/RenameCall.tsx | Rep only
F9.8 | Timestamped comments, mentions, visibility | PARTIAL | src/components/remote-sales/RemoteCallComments.tsx (0293, 0333) | Missing hashtags (searchable)
F9.9 | Host stats in side panel | BUILT | src/components/sales-coach/RemoteCallPanel.tsx:563 | —
F9.10 | Share internally | PARTIAL | src/components/remote-sales/CallAccessGrants.tsx | Only admins grant; no user-to-colleague share with a message
F9.11 | Share with customers by link | BLOCKED | code done: src/lib/coach/remote/shareLinks.ts:13, src/app/share/page.tsx, 0399; D11 | EXTERNAL_SHARING_ENABLED off
F9.12 | Share view tracking | BLOCKED | code done: 0400_share_link_list.sql; D11 | —
F9.13 | Snippets | PARTIAL | src/lib/coach/remote/library.ts (clips, 0280) | Clip audio can't be cut: no clip download/embed
F9.14 | Embed a call | BLOCKED | code done: src/app/embed/call/[id]/page.tsx, 0405; D11 | —
F9.15 | Download audio/transcript | BUILT | src/app/api/coach/remote/[id]/download/route.ts | —
F9.16 | Listen later / add to library | BUILT | src/app/api/coach/remote/library/route.ts | —
F9.17 | Trim with restore | BUILT | src/lib/coach/remote/trim.ts | No 6-month window
F9.18 | Permanent delete | PARTIAL | src/app/api/coach/sales-session/[id]/delete-recording/route.ts | Audio only; no whole-call delete (founder rule in route comment only)
F9.19 | Set a call private | PARTIAL | src/app/api/coach/remote/[id]/hidden/route.ts (hide by phrase) | No owner's one-call private toggle
F9.20 | Notes during a call | BUILT | src/components/remote-sales/CallNotes.tsx | —
F10.1 | Talk ratio | BUILT | src/lib/coach/remote/stats.ts | —
F10.2 | Longest monologue | BUILT | src/lib/coach/remote/stats.ts | —
F10.3 | Longest customer story | BUILT | src/lib/coach/remote/stats.ts | —
F10.4 | Interactivity | BUILT | src/lib/coach/remote/stats.ts | —
F10.5 | Patience | BUILT | src/lib/coach/remote/stats.ts | —
F10.6 | Question rate | BUILT | src/lib/coach/remote/stats.ts | —
F10.7 | Activity stats | BUILT | src/components/remote-sales/TeamUsage.tsx | —
F10.8 | Email responsiveness | BLOCKED | revenue R7 | —
F10.9 | Team page controls | BUILT | src/components/remote-sales/TeamCallStats.tsx | —
F10.10 | Call categories | BUILT | src/lib/coach/remote/callCategories.ts; 0367 | —
F10.11 | Topic/tracker share per team | PARTIAL | src/lib/coach/remote/coverageShare.ts | No time-per-topic (no topic durations)
F10.12 | Scorecards tab on Team page | BUILT | src/components/sales-coach/CoachAssessmentBoard.tsx | Lives in Sales Coach
F10.13 | Whisper: top-performer recommendations | PARTIAL | src/lib/coach/remote/interactionAlerts.ts | No top-performer comparison (benchmarks avoided by design, 04-CONVERSATION-METRICS.md:24)
F10.14 | Field-session stats | PARTIAL | src/lib/coach/pitchScore/rubric.ts | No computed time-to-pitch/objection/close-attempt counts for door
F11.1 | Keyword trackers | BUILT | src/lib/coach/remote/trackers.ts | No CSV phrase import
F11.2 | AI trackers (question-based) | PARTIAL | src/lib/coach/remote/smartTrackers.ts | No plain-language question mode / similar-tracker warning
F11.3 | Tracker scope & partial-call window | PARTIAL | src/lib/coach/remote/trackers.ts:17 | No last-part/% window, deal-stage or participant filter
F11.4 | Preview against a sample | BUILT | src/app/api/coach/remote/trackers/preview/route.ts | —
F11.5 | Start/end dates, backfill | BUILT | supabase/migrations/0344_tracker_dates.sql | —
F11.6 | Credit estimate blocks publish | BLOCKED | OPEN.md:700 (pricing) | —
F11.7 | Pre-built trackers | PARTIAL | src/lib/coach/v5/salesIntel.ts | No switchable ready-made tracker pack
F11.8 | Example-based smart trackers | BUILT | src/lib/coach/remote/smartTrackerScan.ts | Founder match check open (OPEN.md:555)
F11.9 | Where tracker results appear | BUILT | src/components/sales-coach/TrackerHitChips.tsx | —
F11.10 | Trackers per workspace | DECIDED-NOT-BUILT | rss 00-OPEN-DECISIONS.md:137 | —
F11.11 | Topics on the timeline | BUILT | src/app/api/coach/remote/[id]/topic-sections/route.ts | On request (OPEN.md:658)
F11.12 | Search by topic share | BLOCKED | OPEN.md:663 | —
F12.1 | Call search, 100+ filters | PARTIAL | src/lib/coach/remote/search.ts | Missing duration, account/deal, comment, other stat filters
F12.2 | Saved searches | BUILT | src/app/api/coach/remote/saved-searches/route.ts | —
F12.3 | Download call data | BUILT | src/app/api/coach/remote/search/export/route.ts | —
F12.4 | Global search | PARTIAL | src/app/api/search/route.ts | No accounts, deals, contacts
F12.5 | Your / Company library | BUILT | src/lib/coach/remote/library.ts | —
F12.6 | Nested folders with notes | BUILT | supabase/migrations/0353_library_nested_folders.sql | —
F12.7 | Streams | BUILT | src/lib/coach/remote/savedSearchFollow.ts; 0362 | In-app only (D10)
F12.8 | Share a folder | DECIDED-NOT-BUILT | OPEN.md:657 (managers only) | —
F12.9 | Folder usage report | PARTIAL | src/app/api/coach/remote/library/route.ts:187 | No downloadable report
F13.1 | Call highlights brief | BUILT | src/lib/coach/remote/callBrief.ts | —
F13.2 | Brief templates | BUILT | src/lib/coach/remote/briefTemplates.ts; 0364 | —
F13.3 | Switch brief type on a call | BUILT | src/components/remote-sales/CustomBriefs.tsx | On click only (decided)
F13.4 | Contact/account/deal briefs | PARTIAL | src/lib/coach/remote/revenue/dealBrief.ts | No stored account brief; no contact brief
F13.5 | Automated briefs | BUILT | src/lib/coach/remote/engage/agents.ts (action brief); 0379 | —
F13.6 | Meeting prep | BUILT | supabase/migrations/0390_meeting_prep_trigger.sql | —
F13.7 | Follow-up email draft | BUILT | src/app/api/coach/remote/[id]/followup/route.ts | No recording link (D11), no style choice
F13.8 | Assistant chat | BUILT | src/lib/coach/remote/askCoach.ts | —
F13.9 | Answers cite moments | BUILT | src/lib/coach/remote/askCoach.ts | —
F13.10 | Calls/folders/streams/files as context | PARTIAL | src/lib/coach/remote/askCoach.ts | No file upload; no saved search as context
F13.11 | Create documents/assets | PARTIAL | src/lib/coach/remote/battlecard.ts | Battlecard only, unsaved; no FAQ/script docs saved & revisable
F13.12 | Deep mode | BUILT | src/lib/coach/remote/askCoach.ts:297 | —
F13.13 | Ask across calls | BUILT | src/app/api/coach/remote/ask/route.ts | —
F14.1 | Theme analysis | PARTIAL | src/lib/coach/remote/market.ts | No question+filters → themes/sub-themes/quotes run
F14.2 | Runs on tracker-flagged calls | PARTIAL | src/lib/coach/remote/search.ts:207 | Needs F14.1
F14.3 | Monthly analysis quota | BLOCKED | OPEN.md:700 (pricing) | —
F14.4 | Theme → tracker | BUILT | src/components/remote-sales/MarketView.tsx | —
F14.5 | Shared analysis list | PARTIAL | src/lib/coach/remote/marketRead.ts | No saved/shared analyses (needs F14.1)
F14.6 | Market page | BUILT | src/lib/coach/remote/market.ts | —
F15.1 | Five question types | DECIDED-NOT-BUILT | rss D7 | —
F15.2 | Range scales | DECIDED-NOT-BUILT | rss D7 | —
F15.3 | Weights to 100% | DECIDED-NOT-BUILT | rss D7 | —
F15.4 | Calculated overall score | BUILT | src/lib/coach/pitchScore/scorePitch.ts | —
F15.5 | Mandatory and N/A | PARTIAL | supabase/migrations/0331_rubric_item_na.sql | Mandatory moot without builder (D7)
F15.6 | Answer guide | BUILT | src/lib/coach/pitchScore/rubricRemote.ts | —
F15.7 | Per-question AI mode | DECIDED-NOT-BUILT | rss D7 | —
F15.8 | AI Call Reviewer | BUILT | src/lib/coach/pitchScore/scoreSession.ts:314 | No admin on/off switch
F15.9 | Auto-review selection filters | DECIDED-NOT-BUILT | OPEN.md:660 | —
F15.10 | Who gets scored | BLOCKED | OPEN.md:665 (diarization) | —
F15.11 | Apply to past calls | BUILT | src/app/api/coach/sales-session/pitch-score/backfill/route.ts | —
F15.12 | Score visibility | BUILT | supabase/migrations/0401_score_visibility.sql | API/webhook ignore it (OPEN.md rss-p11)
F15.13 | Notify scored person | BUILT | supabase/migrations/0332_notify_call_scored.sql | —
F15.14 | Override AI scores | BUILT | src/lib/coach/pitchScore/applyOverride.ts | —
F15.15 | Non-deterministic AI scores | BUILT | src/lib/coach/remote/rescore.ts | —
F15.16 | Learning resources on low scores | PARTIAL | src/lib/coach/remote/repNeeds.ts | Not shown on the low-scored call page
F15.17 | Destructive edits warning | BUILT | src/lib/coach/pitchScore/scoreHistory.ts | —
F15.18 | Scorecard filter in search | PARTIAL | src/lib/coach/remote/search.ts:20 | No rubric-version filter
F15.19 | Scorecards via API | BUILT | src/app/api/v1/scores/route.ts | No rubric-definition endpoint
F15.20 | Evidence quotes | BUILT | src/components/sales-coach/PitchDetail.tsx | —
F15.21 | Rep dispute | BUILT | src/app/api/coach/sales-session/pitch-score/dispute/route.ts | —
F16.1 | Feedback request | BUILT | src/app/api/coach/remote/[id]/feedback-request/route.ts | —
F16.2 | 'Feedback given' rules | BUILT | src/lib/coach/remote/feedback.ts | —
F16.3 | Mark feedback given (offline) | PARTIAL | src/lib/coach/remote/feedback.ts:26 | Pattern only; no per-call "Mark it"
F16.4 | Request closure | BUILT | src/lib/coach/remote/feedback.ts | —
F16.5 | Coaching inbox | BUILT | src/components/sales-coach/CoachingInbox.tsx | —
F16.6 | Inbox actions/filters | BUILT | src/lib/coach/remote/interactionAlerts.ts | —
F16.7 | Inbox scope | BUILT | src/app/api/coach/remote/coaching-inbox/route.ts | —
F16.8 | Coaching metrics per manager | PARTIAL | src/app/api/coach/remote/coaching-metrics/route.ts | No calls-with-scorecards, manual-feedback, call-type filter columns
F16.9 | Activity when coaching happened | BUILT | src/app/api/coach/remote/coaching-metrics/route.ts:54 | —
F16.10 | Listening tracking | BUILT | src/app/api/coach/remote/[id]/listen/route.ts | —
F16.11 | Coaching export + monthly email | PARTIAL | coaching-metrics/route.ts:274 (CSV) | Email not built (D10)
F16.12 | Coaching routines | BUILT | src/lib/coach/remote/routine.ts | —
F17.1 | Trainings of lessons + practice | BUILT | src/lib/coach/remote/courses.ts; 0355 | —
F17.2 | Lesson content blocks | PARTIAL | supabase/migrations/0359_lesson_content.sql | No mandatory-watch
F17.3 | Scenario from real calls | BUILT | src/app/api/coach/remote/scenarios/draft/route.ts | —
F17.4 | Test the scenario | BUILT | src/components/sales-coach/TrainingManager.tsx:210 | —
F17.5 | Voice role-play | DECIDED-NOT-BUILT | rss D9 | —
F17.6 | Scored by live scorecard | DECIDED-NOT-BUILT | rss D9 | —
F17.7 | Pass threshold, retries | BUILT | src/lib/coach/remote/training.ts | —
F17.8 | AI Q&A after practice | BUILT | src/app/api/coach/remote/practice-ask/route.ts | —
F17.9 | Practice marked internal | BUILT | src/lib/coach/v5/practiceAnalytics.ts | —
F17.10 | Assignments with due dates | BUILT | src/app/api/coach/remote/assignments/route.ts | —
F17.11 | Submission notifies manager | BUILT | supabase/migrations/0283_notify_training_attempted.sql | —
F17.12 | Dry Run for upcoming meeting | PARTIAL | src/lib/coach/remote/stageTraining.ts | No persona built from the deal's account/contacts/calls
F17.13 | Lessons as programmes | BUILT | src/lib/coach/remote/coursePractice.ts | —
F17.14 | Enable seat required | DECIDED-NOT-BUILT | rss 00-OPEN-DECISIONS.md:137 | —
F18.1 | Initiative board | PARTIAL | src/components/sales-coach/AdoptionBoard.tsx | No deal-based mode
F18.2 | Adoption calculation | PARTIAL | src/lib/coach/remote/adoption.ts | No deal-based %
F18.3 | High/low adoption goals | BUILT | supabase/migrations/0318_tracker_adoption_goals.sql | —
F18.4 | Adoption over time/by team | BUILT | src/components/sales-coach/TrackerAdoption.tsx | —
F18.5 | Adoption vs outcomes | PARTIAL | src/lib/coach/remote/market.ts | No win rate said-vs-not per tracked message on the board
F19.1 | Points per session | BUILT | src/lib/coach/gamification/bankPoints.ts | —
F19.2 | Scoreboard | BUILT | src/lib/coach/pitchScore/leaderboard.ts | —
F19.3 | Manager alert on strong session | BUILT | src/lib/coach/gamification/notify.ts | —
F19.4 | AI daily door target | BUILT | src/lib/coach/doorlog/deriveGoal.ts | —
F20.1 | Deal boards | BUILT | src/components/remote-sales/DealBoard.tsx | No custom/tracker columns
F20.2 | Inline CRM editing | DECIDED-NOT-BUILT | revenue 00-OPEN-DECISIONS.md:35 (R2) | —
F20.3 | Deal panel | BUILT | src/components/remote-sales/RemotePipeline.tsx:491 | —
F20.4 | AI-suggested deal updates | BUILT | src/lib/coach/remote/revenue/dealBrief.ts | Next steps → to-dos
F20.5 | Deal warnings | BUILT | src/lib/coach/remote/dealRisk.ts | 7/8 (no email, R7); thresholds hard-coded (see mismatch)
F20.6 | Methodology playbooks | BUILT | src/lib/coach/remote/revenue/playbook.ts | MEDDICC/BANT/SPICED/custom
F20.7 | AI Deal Reviewer | BUILT | src/lib/coach/remote/revenue/playbookReview.ts | —
F20.8 | Playbook CRM sync | DECIDED-NOT-BUILT | revenue R2 | —
F20.9 | Deal likelihood score | DECIDED-NOT-BUILT | revenue 00-OPEN-DECISIONS.md:15 (R8) | —
F20.10 | Win/loss analytics | BUILT | src/lib/coach/remote/winLoss.ts | Floor 5 not 100 (see mismatch)
F20.11 | Deal drivers | BUILT | src/lib/coach/remote/revenue/drivers.ts | —
F20.12 | Opportunity teams & splits | BUILT | src/lib/coach/remote/revenue/dealSplits.ts; 0394 | —
F20.13 | Board recipes | PARTIAL | src/app/api/coach/remote/deal-views/route.ts | Personal views only; no shipped recipe views
F20.14 | Single-visit sale record | PARTIAL | 0205_kpi_foundation.sql | Door session lacks product/closed_at
F21.1 | Account boards | PARTIAL | src/components/remote-sales/RemoteAccounts.tsx | No saved filter tabs
F21.2 | Account panel | PARTIAL | src/components/remote-sales/RemoteAccount.tsx | No account brief / notes / timeline filter
F21.3 | Account console | BUILT | src/app/dashboard/remote-sales/accounts/[aid]/page.tsx | —
F21.4 | Activity level | BUILT | src/lib/coach/remote/revenue/activity.ts | 21/180/365 windows not exposed
F21.5 | Accounts visible to all | DECIDED-NOT-BUILT | revenue R11 | —
F21.6 | Household record for door | DECIDED-NOT-BUILT | rss 00-OPEN-DECISIONS.md:141 | —
F22.1 | Forecast boards per line of business | PARTIAL | src/components/remote-sales/ForecastBoard.tsx | One board per company (R12 stand-in)
F22.2 | Submission/metric/target columns | BUILT | src/lib/coach/remote/revenue/forecast.ts | —
F22.3 | Submit with note | PARTIAL | ForecastBoard.tsx:263; 0381:13 | Note refused on purpose (erasure); no monthly split of quarter
F22.4 | Deadlines and reminders | BUILT | src/lib/coach/remote/revenue/forecastReminders.ts | —
F22.5 | Weekly company snapshot | PARTIAL | 0376 submissions; 0382 warning snapshots | No weekly snapshot of all deal amounts/stages
F22.6 | Category movement with audit | PARTIAL | src/lib/coach/remote/revenue/forecast.ts:67 | No deal-level categories / move reason
F22.7 | Forecast accuracy | BUILT | src/lib/coach/remote/revenue/forecast.ts:92 | —
F22.8 | AI Revenue Predictor | DECIDED-NOT-BUILT | revenue 00-OPEN-DECISIONS.md:33 (R8) | —
F22.9 | Forecast analytics family | PARTIAL | src/lib/coach/remote/pipelineChanges.ts | No pacing-to-target, no forecast CSV
F23.1 | Preset metrics | BUILT | src/app/dashboard/sales-coach/kpi/page.tsx | —
F23.2 | Basic metrics | DECIDED-NOT-BUILT | rss 00-OPEN-DECISIONS.md:144 | —
F23.3 | Formula metrics | DECIDED-NOT-BUILT | rss 00-OPEN-DECISIONS.md:144 | —
F23.4 | Targets | BUILT | supabase/migrations/0386_team_revenue_targets.sql | Team revenue only (decided)
F23.5 | List views for drill-down | PARTIAL | src/app/dashboard/sales-coach/kpi/page.tsx | No field/sort choice (dashboards decision)
F23.6 | Custom widgets | DECIDED-NOT-BUILT | rss 00-OPEN-DECISIONS.md:144 | —
F23.7 | Attainment/funnel/trend widgets | PARTIAL | src/lib/coach/remote/pipelineChanges.ts | No attainment-over-periods, no stage-to-stage conversion
F23.8 | Team & period selectors | BUILT | src/app/dashboard/sales-coach/kpi/page.tsx:172 | —
F23.9 | Publish/share dashboards | DECIDED-NOT-BUILT | rss 00-OPEN-DECISIONS.md:144 | —
F23.10 | Dashboard recipes | DECIDED-NOT-BUILT | rss 00-OPEN-DECISIONS.md:144 | —
F23.11 | Opportunity field history | BUILT | src/lib/coach/remote/revenue/fieldHistory.ts | —
F24.1 | Flow step types | PARTIAL | src/lib/coach/remote/engage/flows.ts; 0377 | Manual email/call/task; auto email (E1), LinkedIn (E5) out; no AI nudge drafts
F24.2 | Step timing | PARTIAL | src/lib/coach/remote/engage/flows.ts:35 | No send window / recipient TZ (matters after E1)
F24.3 | Threading & recipients | PARTIAL | src/components/remote-sales/RemoteEngage.tsx:121 | No CC/BCC presets / {my_manager}
F24.4 | Rulesets | PARTIAL | src/lib/coach/remote/engage/flows.ts:46 | One fixed set (E2); no ruleset table
F24.5 | Ruleset beats outcome automation | BUILT | src/lib/coach/remote/engage/flows.ts:125 | —
F24.6 | Company/personal/shared flows | PARTIAL | src/app/api/coach/remote/engage/flows/route.ts | No sharing a personal flow
F24.7 | Flows via API | PARTIAL | src/app/api/v1/flows/route.ts | Read only; no assign/unassign (write scope)
F24.8 | AI flow builder | DECIDED-NOT-BUILT | engage 00-OPEN-DECISIONS.md:25 | —
F24.9 | Migrate from Outreach/Salesloft | MISSING | none | CSV/JSON sequence importer into engage_flows. M. Deps 0377. Low value until asked
F25.1 | Click-to-call dialer | BLOCKED | engage E4; OPEN.md engage-e1 | tel: stand-in
F25.2 | Seat-scoped dialer | DECIDED-NOT-BUILT | engage E4 | —
F25.3 | Business numbers/local presence | DECIDED-NOT-BUILT | engage E4 | —
F25.4 | Inbound calls | DECIDED-NOT-BUILT | engage E4 | —
F25.5 | Dialer recording rules | DECIDED-NOT-BUILT | engage E4 | —
F25.6 | Trusted calling | DECIDED-NOT-BUILT | engage E4 | —
F25.7 | Default call outcomes | BUILT | src/lib/coach/remote/engage/flows.ts:75 | —
F25.8 | Outcome connect/sentiment | BUILT | src/lib/coach/remote/engage/flows.ts:73 | —
F25.9 | Required outcome | BUILT | src/app/api/coach/remote/engage/enrolments/route.ts:94 | —
F25.10 | Custom outcomes | DECIDED-NOT-BUILT | engage E3 | —
F25.11 | AI call outcomes | BUILT | src/lib/coach/remote/followThrough.ts | —
F25.12 | Voicemail drop etc. | DECIDED-NOT-BUILT | engage E4 | —
F26.1 | Email sending limits | BLOCKED | engage E1 | —
F26.2 | Tracking, branded links, opt-out | BLOCKED | engage E1 | —
F26.3 | To-dos | PARTIAL | src/lib/coach/remote/engage/today.ts | No snooze, admin reassign, single combined list
F26.4 | Follow-up to-dos from action items | BUILT | src/lib/coach/remote/followThrough.ts | —
F26.5 | Enrich | DECIDED-NOT-BUILT | engage 00-OPEN-DECISIONS.md:24 | —
F26.6 | Recommended contacts | BUILT | src/lib/coach/remote/revenue/recommendedContacts.ts | —
F26.7 | Engage activity metrics | BUILT | src/app/api/coach/remote/engage/stats/route.ts | —
F26.8 | Engage performance metrics | PARTIAL | src/lib/coach/remote/engage/flows.ts:105 | Open/click/bounce need E1 tracking
F26.9 | Flow analytics | PARTIAL | src/app/api/coach/remote/engage/stats/route.ts | No step-level metrics / drill to people
F26.10 | Outcome colour categories | BUILT | src/lib/coach/v5/outcomeLabels.ts:42 | Engage picker not coloured
F27.1 | Prebuilt agent catalogue | PARTIAL | src/lib/coach/remote/engage/agentTemplates.ts | 6 templates, not a named catalogue
F27.2 | On-demand agents | BUILT | src/app/api/coach/remote/on-demand-agents/route.ts | Deal Ask only; account Ask not wired (OPEN.md:678)
F27.3 | Automated agents: trigger | BUILT | src/lib/coach/remote/engage/agentSchema.ts | —
F27.4 | Agent actions in sequence | PARTIAL | src/lib/coach/remote/engage/agentSchema.ts | No "add to flow", no free AI-prompt action
F27.5 | Run-as permissions | BUILT | src/lib/coach/remote/engage/agents.ts | —
F27.6 | Test/enable/run history | BUILT | src/app/api/coach/remote/agents/route.ts | —
F27.7 | Agent credit behaviour | BLOCKED | OPEN.md:700 (pricing) | —
F27.8 | Skills | PARTIAL | src/lib/coach/remote/promptLibrary.ts | No reusable skill objects shared by agents/Ask/MCP
F27.9 | Agent templates | BUILT | src/lib/coach/remote/engage/agentTemplates.ts | —
F27.10 | AI Data Extractor | BUILT | src/lib/coach/remote/revenue/playbookReview.ts | —
F27.11 | Automation rules (legacy) | PARTIAL | src/lib/coach/remote/hidePhrases.ts; webhooks.ts | No filter-driven webhook/auto-delete rules
F27.12 | Agent that praises | BUILT | src/lib/coach/gamification/notify.ts | —
F28.1 | What consumes credits | PARTIAL | src/app/api/coach/remote/ai-usage/route.ts; 0403 | Usage only; no credits (pricing); realtime/TTS unmetered
F28.2 | Unit prices | BLOCKED | OPEN.md:700 | —
F28.3 | Pool allocation | BLOCKED | OPEN.md:700 | —
F28.4 | Credit profiles | BLOCKED | OPEN.md:700 | —
F28.5 | Usage alerts | BLOCKED | OPEN.md:700 | —
F28.6 | Graceful exhaustion | BLOCKED | OPEN.md:700 | —
F28.7 | Internal AI cost ledger | BUILT | src/lib/llm/usageLedger.ts | —
F29.1 | Match attendees to contacts | PARTIAL | src/app/api/coach/remote/[id]/contacts/route.ts | Manual; auto-match out (R2)
F29.2 | Associate accounts | PARTIAL | src/lib/coach/remote/revenue/accounts.ts | Via deal link only (R2)
F29.3 | Associate deals | PARTIAL | src/app/api/coach/remote/[id]/pipeline-link/route.ts | Manual link only (R2)
F29.4 | Simulate/reassociate | PARTIAL | [id]/pipeline-link/route.ts | No rules to simulate (R2)
F29.5 | Import CRM objects | DECIDED-NOT-BUILT | revenue R2 | —
F29.6 | Write activities back | DECIDED-NOT-BUILT | revenue R2 | Send-to-CRM webhook stand-in (crmExport.ts)
F29.7 | Generic CRM API | DECIDED-NOT-BUILT | revenue R2 | —
F29.8 | Native CRMs | DECIDED-NOT-BUILT | revenue R2; OPEN.md:642 | —
F29.9 | No-CRM mode | BUILT | src/lib/coach/remote/revenue/accounts.ts | —
F30.1 | Notification preferences | PARTIAL | src/lib/notifications/mutes.ts | Mutes on 4 notice kinds; no channel/frequency (D10)
F30.2 | In-app inbox | BUILT | src/app/dashboard/notifications/page.tsx | —
F30.3 | Stream/account digest emails | PARTIAL | src/app/api/coach/gamification/weekly-digest-cron/route.ts | Reps' weekly only (D10)
F30.4 | Slack | DECIDED-NOT-BUILT | rss 00-OPEN-DECISIONS.md:139 (D10) | —
F30.5 | Teams / Copilot | DECIDED-NOT-BUILT | rss 00-OPEN-DECISIONS.md:139 | MCP covers Copilot-style access
F30.6 | Chrome extension / Outlook add-in | PARTIAL | extension-sales/adapters.js | No calendar prep, add-to-flow from page
F30.7 | Mobile app | BLOCKED | OPEN.md:666 (separate repo) | —
F30.8 | Listen in the car | BUILT | src/lib/hooks/useCallMediaSession.ts | —
F30.9 | Passcode-only devices | BLOCKED | OPEN.md:666 | —
F31.1 | Calls API | PARTIAL | src/app/api/v1/calls/route.ts | No date/participant filters, no get-one; transcripts excluded on purpose
F31.2 | Users & stats API | BUILT | src/app/api/v1/stats/route.ts | —
F31.3 | Settings/library/coaching/tasks APIs | PARTIAL | src/app/api/v1/library/route.ts | No trackers/scorecards/settings endpoints
F31.4 | Meetings API | MISSING | none | v1 write endpoint for a deal's booked next call. S. Deps a write key scope
F31.5 | Audit log API | BUILT | src/app/api/v1/audit/route.ts | —
F31.6 | Rate limits | BUILT | src/lib/api/publicApi.ts | —
F31.7 | OAuth apps | DECIDED-NOT-BUILT | engage 00-OPEN-DECISIONS.md:14 (E7, later) | —
F31.8 | Webhook rules | BLOCKED | code done: src/lib/coach/remote/webhooks.ts; OPEN.md:566 (RSS_WEBHOOK_SIGNING_SECRET) | Per event, not per filter
F31.9 | API/MCP usage report | BUILT | src/app/api/coach/remote/settings/api-keys/usage/route.ts | —
F32.1 | MCP server tools | BUILT | src/lib/api/mcpTools.ts | —
F32.2 | Auto/manual registration | PARTIAL | src/app/api/mcp/route.ts | Manual key only; no OAuth registration
F32.3 | Personal vs shared access | BLOCKED | OPEN.md:613 (SUPABASE_JWT_SECRET) | Company keys only
F32.4 | Supported clients | PARTIAL | src/components/remote-sales/ApiKeysPanel.tsx:75 | Bearer only; claude.ai/ChatGPT connectors usually want OAuth (unverified)
F32.5 | MCP client in agents/Assistant | MISSING | none | Outbound MCP connections page + agent/Ask use. L. Deps per-tool credentials, F27.8 skills
F32.6 | Per-user MCP permission/metering | BLOCKED | OPEN.md:613 + 700 | —
F33.1 | Retention period | BUILT | src/lib/coach/remote/retention.ts | —
F33.2 | Library exemption from retention | PARTIAL | src/app/api/coach/sales-session/recording-purge-cron/route.ts:73 | Only recording_saved exempt; company-library calls lose audio
F33.3 | Numeric redaction | PARTIAL | src/lib/coach/remote/redact.ts | Transcript only; audio muting later (OPEN.md:667)
F33.4 | PHI redaction | PARTIAL | src/lib/coach/remote/redactHealth.ts; 0404 | No names/conditions (model pass, proposal)
F33.5 | PCI scope | PARTIAL | src/lib/coach/remote/redact.ts | Digit runs only; no scope/cert
F33.6 | Data-subject erasure | BUILT | src/app/api/coach/remote/erasure/route.ts | —
F33.7 | Encryption / BYOK | PARTIAL | src/app/privacy/page.tsx:289 | No BYOK (hosting tier)
F33.8 | Exclusions / auto-private | PARTIAL | src/lib/coach/remote/hidePhrases.ts | Domain exclusions need participant emails
F33.9 | Certifications | BLOCKED | src/app/privacy/page.tsx:389 | Outside audits
F33.10 | Trusted IPs | BUILT | src/lib/api/ipAllow.ts; 0393 | —
F34.1 | Daily warehouse export | MISSING | none | Scheduled export to S3/BigQuery/Snowflake. L. Deps customer creds; API stands in (E17)
F34.2 | Documented table groups | PARTIAL | src/lib/api/publicApiRead.ts | No published API schema/docs page
F34.3 | API vs Data Cloud guidance | BUILT | src/components/remote-sales/ApiKeysPanel.tsx:81 | —
F35.1 | Per-user licence + platform fee | BLOCKED | OPEN.md:701 | —
F35.2 | Modular packaging | BLOCKED | OPEN.md:701 | —
F35.3 | Reported prices | N/A | — | Third-party price facts
F35.4 | Metered AI credits | BLOCKED | OPEN.md:701 | —

## Record vs code mismatches

- R4 (docs/ELOSTATE-REVENUE-BUILD-PLAN/docs/00-OPEN-DECISIONS.md:10) says the warning thresholds are company settings with Gong defaults (14 days with no activity). The code hard-codes them: src/lib/coach/remote/dealRisk.ts:19-28 sets QUIET_DAYS=21, GHOSTED_DAYS=7, MIN_CONTACTS=2 and CLOSE_WINDOW_DAYS=30. Only the per-stage stall_days (0372) can be set.
- R6 (revenue 00:15, 02-FEATURE-MENU:22) says win/loss shows from 100 closed deals. The code shows a rate from 5 per row (src/lib/coach/remote/winLoss.ts:10). docs/tbc/2026-11-27-revenue-p4-analytics/think.md:21 says "the plan's 00 is updated", but it wasn't.
- F22.3 "Submit with a note" (revenue 02-FEATURE-MENU:27). Migration 0381:13 refuses any note, on purpose, so that erasure can reach everything.
- E8 / Engage 02-FEATURE-MENU:14 says MCP and API keys act "as the key's person". The code only has company-wide keys (src/lib/api/publicApi.ts). OPEN.md:613 admits this.
- rss 02-FEATURE-MENU:116 says number redaction covers "transcript and audio" and cites redaction.ts. Only the transcript is redacted, and the file is redact.ts.
- F33.2: library calls are not exempt from retention. recording-purge-cron/route.ts:73 skips only recording_saved calls, so company-library calls lose their audio after 90 days.
- DealBoard.tsx:10 and the deal-views route credit F20.13 (board recipes), but only personal saved views exist.
- Stale in the other direction (built, but the record says not built or not decided): rss 00-OPEN-DECISIONS "Deliberately not built" lists deals and forecast, sequences, the API and MCP, streams and the follow-up draft. revenue 02:37 lists splits. OPEN.md:698-699 lists F2.9 and F9.11/12/14 as waiting on a founder decision. rss 02-FEATURE-MENU:60 lists dispute notifications as a proposal (built in 0305). rss 02:81 cites snippets.ts, which doesn't exist (the code is library.ts, 0280). Code comments in lockout.ts:1 and feedback.ts:5 still say D4 and D8 are "NOT DECIDED".
- src/app/privacy/page.tsx:305 names Anthropic, but production runs on DeepSeek (OPEN.md:569, founder deferred).
