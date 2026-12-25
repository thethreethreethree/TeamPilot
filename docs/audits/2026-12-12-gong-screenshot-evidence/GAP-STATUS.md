# Gong capability catalogue vs EloState code: gap status

Catalogue items: 577 · status rows: 577 · catalogue items without a status: 0 · status rows not in the catalogue: 0

Every status is [OBSERVED] from reading code. Importance (CORE/HIGH/MEDIUM/LOW) is [INFERRED] from how prominently Gong markets the capability.

| Area | BUILT | PARTIAL | MISSING | DIFFERENT | DECIDED-NOT | BLOCKED-EXTERNAL | Total |
|---|---|---|---|---|---|---|---|
| Platform & data | 6 | 23 | 14 | 5 | 18 | 1 | 67 |
| Conversation intelligence | 57 | 28 | 8 | 6 | 6 | 5 | 110 |
| AI agents & Assistant | 17 | 32 | 10 | 0 | 1 | 1 | 61 |
| Deals & pipeline | 35 | 24 | 13 | 1 | 4 | 0 | 77 |
| Accounts | 5 | 8 | 9 | 0 | 0 | 0 | 22 |
| Forecast | 9 | 11 | 6 | 1 | 1 | 0 | 28 |
| Engage | 6 | 17 | 10 | 0 | 18 | 2 | 53 |
| Enable | 25 | 21 | 4 | 2 | 2 | 0 | 54 |
| Customer success & marketing uses | 3 | 7 | 3 | 0 | 0 | 0 | 13 |
| Dashboards & analytics | 6 | 9 | 4 | 0 | 4 | 0 | 23 |
| Security, compliance & admin | 6 | 12 | 10 | 3 | 1 | 2 | 34 |
| Commercial | 2 | 10 | 21 | 0 | 2 | 0 | 35 |
| **All** | **177** | **202** | **112** | **18** | **57** | **11** | **577** |

## CORE / HIGH — MISSING (3)

- **C-CI-04** [HIGH] Video recording and screen-share capture (faces, slides) — MISSING. Missing: Audio only: no video or screen-share capture; uploaded video files are played as audio (<audio> player), no faces or slides.  
  Gong evidence: 975_legal__privacy-policy.png, 676_conference-call-transcription-software.png, 1171_press__us-patent-granted-to-gong-io-for-automated-web-and-video-conference-recording-technology.png · EloState code: src/components/sales-coach/RemoteCallPanel.tsx, src/components/sales-coach/SessionRecordingUpload.tsx
- **C-FCST-16** [HIGH] Pipeline coverage — MISSING. Missing: No pipeline coverage (open pipeline / remaining target) anywhere.  
  Gong evidence: 1024_press__as-economic-headwinds-grow-stronger-only-24-of-sales-leaders-are-confident-in-their-teams-revenue-forecast.png, 1418_resources__templates__sales-forecast-template-excel.png, 086_blog__announcing-gong-agents-for-revenue-teams.png · EloState code: src/lib/coach/remote/revenue/forecast.ts
- **C-SEC-01** [HIGH] SOC 2 Type 2 — MISSING. Missing: No SOC 2 attestation or certification.  
  Gong evidence: 1575_solutions__tech.png, 1566_solutions.png, 1570_solutions__manufacturing.png · EloState code: src/app/privacy/page.tsx

## CORE / HIGH — PARTIAL (49)

- **C-ENAB-01** [CORE] Gong Enable (product) — PARTIAL. Missing: Voice role-play, manager-built scorecards, certifications.  
  Gong evidence: 1007_platform__mission-andromeda.png, 1013_platform__sales-enablement-software.png, 001_home.png · EloState code: src/components/sales-coach/CoachingInbox.tsx, src/app/dashboard/remote-sales/training/page.tsx, src/app/dashboard/sales-coach/roleplay/page.tsx
- **C-ENG-01** [CORE] Gong Engage (product) — PARTIAL. Missing: Automatic email sending, open/click tracking, an in-app dialer, LinkedIn steps, enrichment and CRM sync.  
  Gong evidence: 995_platform.png, 001_home.png, 1014_platform__sales-engagement-software.png · EloState code: src/components/remote-sales/RemoteEngage.tsx, src/lib/coach/remote/engage/flows.ts, src/lib/coach/remote/engage/today.ts
- **C-ENG-02** [CORE] Engage Flows (multi-step sequences: manual email, call, LinkedIn, auto email) — PARTIAL. Missing: No LinkedIn step, no auto-sent email step.  
  Gong evidence: 008_account-management-software.png, 1545_sales-coaching-software.png, 1556_sales-pipeline-management-software-tools.png · EloState code: src/lib/coach/remote/engage/flows.ts, src/app/api/coach/remote/engage/flows/route.ts, src/components/remote-sales/RemoteEngage.tsx
- **C-PLAT-09** [CORE] Gong Foundation — PARTIAL. Missing: Calls are captured by mic, upload, extension, door recorder and API upload; there is no automatic capture (no meeting bot D12, no dialer D13, no calendar), so 'every interaction' depends on the rep.  
  Gong evidence: 1005_platform__foundation.png · EloState code: src/app/dashboard/remote-sales, src/components/sales-coach/SessionRecordingUpload.tsx, src/lib/coach/v5/useMeetingCoaching.ts
- **C-PLAT-14** [CORE] Automatic capture of every customer interaction (calls, meetings, emails; 99%) — PARTIAL. Missing: No automatic capture: no meeting bot or calendar scan (D12, rss 00 'Deliberately not built'), no email sync (R7), no dialer (D13). Calls are recorded when the rep starts them or uploads; emails/meetings only if another tool posts them to /api/v1/activities.  
  Gong evidence: 1012_platform__revenue-graph.png, 1549_sales-intelligence-software.png, 1558_sales-software.png · EloState code: src/components/sales-coach/doorlog/useDoorRecorder.ts, src/components/sales-coach/SessionRecordingUpload.tsx, src/app/api/v1/activities/route.ts
- **C-AI-02** [HIGH] AI Briefer — PARTIAL. Missing: No contact briefs (Revenue menu row 12: 'contact briefs (later)'); briefs read only calls (no web/CRM source)  
  Gong evidence: 667_call-recording-software.png, 1004_platform__ai-agents-for-revenue-teams.png, 1583_voice-of-customer-software.png · EloState code: src/components/remote-sales/DealBrief.tsx, src/lib/coach/remote/revenue/dealBriefRun.ts, src/lib/coach/remote/revenue/accountBrief.ts
- **C-AI-09** [HIGH] AI Data Extractor / AI Fields — PARTIAL. Missing: Fills only EloState's playbook (MEDDICC/BANT/SPICED/custom) with rep validation; no user-defined extractor fields and no CRM write-back (Revenue 00 R2: no CRM sync)  
  Gong evidence: 988_meet-the-agents.png, 1004_platform__ai-agents-for-revenue-teams.png, 1005_platform__foundation.png · EloState code: src/lib/coach/remote/revenue/playbookReview.ts, src/lib/coach/remote/engage/agentSchema.ts, src/components/remote-sales/DealPlaybook.tsx
- **C-AI-18** [HIGH] Agent Builder / Agent Studio (custom event-triggered agents, visual editor) — PARTIAL. Missing: Form editor (one trigger, up to 5 actions); no visual workflow canvas, no condition groups, no natural-language agent creation  
  Gong evidence: 1009_platform__mission-callisto.png, 1005_platform__foundation.png, 988_meet-the-agents.png · EloState code: src/lib/coach/remote/engage/agents.ts, src/lib/coach/remote/engage/agentSchema.ts, src/components/remote-sales/RemoteEngage.tsx
- **C-AI-19** [HIGH] Agent triggers (CRM change, AI Tracker, date, contact created, conditions) — PARTIAL. Missing: Triggers: deal stage, tracker heard, close date near, gone quiet, next call tomorrow, call linked; missing contact-created, arbitrary field change and extra conditions  
  Gong evidence: 1005_platform__foundation.png, 1009_platform__mission-callisto.png, 1004_platform__ai-agents-for-revenue-teams.png · EloState code: src/lib/coach/remote/engage/agentSchema.ts
- **C-AI-20** [HIGH] Agent actions (update CRM record, Slack step, enrich, email) — PARTIAL. Missing: Actions: brief, notify (in-app), to-do, webhook, playbook, add to flow; no CRM update (R2), no Slack (Remote-Sales 00 'Slack/Teams' in-app only), no enrich, no email send (E1). Webhooks are queued, not sent, until RSS_WEBHOOK_SIGNING_SECRET is set (OPEN.md 2026-11-25)  
  Gong evidence: 1005_platform__foundation.png, 1009_platform__mission-callisto.png, 1004_platform__ai-agents-for-revenue-teams.png · EloState code: src/lib/coach/remote/engage/agentSchema.ts, src/lib/coach/remote/engage/agents.ts
- **C-AI-28** [HIGH] Gong Assistant (chat) — PARTIAL. Missing: Multi-turn saved chat exists per call; pipeline Ask is multi-turn but unsaved; deal/account/search Ask is single-turn; no standalone Assistant page/entry  
  Gong evidence: 1007_platform__mission-andromeda.png, 1005_platform__foundation.png, 1008_platform__mission-big-dipper.png · EloState code: src/components/sales-coach/SessionCoachTools.tsx, src/components/remote-sales/RemotePipeline.tsx, src/components/remote-sales/AskCalls.tsx
- **C-AI-34** [HIGH] Gong Assistant on Deal Boards and Account Boards — PARTIAL. Missing: Ask on the pipeline (deal board) across deals exists; the Accounts list has no Ask across accounts  
  Gong evidence: 1009_platform__mission-callisto.png, 1090_press__gong-mission-callisto-sales-enrichment-layer.png, 375_blog__mission-callisto-revenue-ai.png · EloState code: src/components/remote-sales/RemotePipeline.tsx, src/lib/coach/remote/askPipeline.ts, src/components/remote-sales/RemoteAccounts.tsx
- **C-AI-36** [HIGH] AI Ask Anything (across calls, deals, accounts, contacts, emails) — PARTIAL. Missing: Ask over calls, deals (with logged emails/meetings) and accounts; nothing for contacts; emails only as logged activity (no email capture, Revenue 00 R7)  
  Gong evidence: 014_ask-anything.png, 1543_sales-call-recording-software.png, 1541_sales-analytics-software.png · EloState code: src/components/remote-sales/AskCalls.tsx, src/app/api/coach/remote/ask/route.ts
- **C-ACCT-01** [HIGH] Account Boards (ARR, product usage, activity) — PARTIAL. Missing: Accounts list has open deals/amount, won/lost, last contact, contacts, activity; no ARR or product usage.  
  Gong evidence: 1011_platform__revenue-forecasting-software.png, 1007_platform__mission-andromeda.png, 1567_solutions__customer-success.png · EloState code: src/components/remote-sales/RemoteAccounts.tsx, src/lib/coach/remote/revenue/accounts.ts
- **C-ACCT-06** [HIGH] Account health — PARTIAL. Missing: Only an activity level; no health assessment (sentiment, competitor, financial risk).  
  Gong evidence: 008_account-management-software.png, 1560_sales-team-productivity-software.png, 1567_solutions__customer-success.png · EloState code: src/lib/coach/remote/revenue/activity.ts
- **C-COM-01** [HIGH] Per-user license plus platform fee — PARTIAL. Missing: Plan tiers and billing status exist in the vendor back office, but billing_status defaults to not_collecting and no Stripe/billing is wired for sales modules; no published per-user price in the product.  
  Gong evidence: 1177_pricing.png, 477_blog__sales-enablement-tools.png · EloState code: supabase/migrations/0049_crm_vendor_back_office.sql, src/app/dashboard/admin/crm/page.tsx
- **C-CI-06** [HIGH] Recording consent controls (per-country options, consent workflows) — PARTIAL. Missing: No per-country/per-team consent profiles, hosted consent page or participant consent workflow; only the rep's per-call confirmation (enforced before live recording or upload).  
  Gong evidence: 015_auto-dialer-software.png, 1546_sales-enablement-software.png, 1551_sales-management-software.png · EloState code: src/components/remote-sales/RecordingConsent.tsx, src/app/api/coach/remote/[id]/consent/route.ts
- **C-CI-11** [HIGH] Speaker identification and separation — PARTIAL. Missing: Sales calls are two voices (rep and everyone else); meetings already separate every speaker. Held 2026-12-14: auto-detect on sales calls could split the rep voice and move scores; needs a multi-voice answer and a before/after first.  
  Gong evidence: 1588_zoom-call-recording.png, 1589_zoom-call-transcription.png, 1565_salesforce-call-recording.png · EloState code: src/lib/care/voice/elevenlabs.ts, src/components/remote-sales/PickYourVoice.tsx, supabase/migrations/0343_call_speaker_names.sql
- **C-CI-27** [HIGH] Ask anything about a call (quick-start prompts, custom questions, copy answer) — PARTIAL. Missing: No quick-start (suggested) questions on a single call's Ask; starters exist only on deal and account Ask.  
  Gong evidence: 670_call-spotlight.png, 014_ask-anything.png, 1543_sales-call-recording-software.png · EloState code: src/lib/coach/remote/askCoach.ts, src/components/sales-coach/SessionCoachTools.tsx, src/components/remote-sales/AskCalls.tsx
- **C-CI-28** [HIGH] Timestamped call comments with @mentions and replies — PARTIAL. Missing: No threaded replies to a comment; comments are keyed to the call's score row, so an unscored call takes none.  
  Gong evidence: 1563_sales-training-software.png, 1553_sales-onboarding.png, 007_account-executives.png · EloState code: src/components/remote-sales/RemoteCallComments.tsx, supabase/migrations/0293_rss_comment_mentions.sql, src/lib/coach/remote/commentTags.ts
- **C-CI-72** [HIGH] Rep vs team average / top-performer comparison — PARTIAL. Missing: Managers see each rep beside the team row; a rep sees only their own 30-day average, not the team's; no top-performer comparison.  
  Gong evidence: 666_call-recording-ringcentral.png, 675_complete-sales-coaching.png, 1553_sales-onboarding.png · EloState code: src/components/remote-sales/TeamCallStats.tsx, src/components/sales-coach/RemoteCallPanel.tsx
- **C-DASH-01** [HIGH] Gong Dashboards (governed metrics, business reviews, drill-down) — PARTIAL. Missing: Fixed screens with drill-down (KPI, forecast, team stats); no governed shared dashboards. Configurable dashboards deliberately not built (Remote-Sales 00 'Formula / metric builder, configurable dashboards')  
  Gong evidence: 1005_platform__foundation.png, 1009_platform__mission-callisto.png, 678_conversation-intelligence.png · EloState code: src/app/dashboard/sales-coach/kpi/page.tsx, src/components/remote-sales/ForecastBoard.tsx, src/components/remote-sales/TeamCallStats.tsx
- **C-DASH-05** [HIGH] Deals Dashboards (booking attainment, gap to target, coverage, pipeline created) — PARTIAL. Missing: Closed won, target, pace gap, open closing shown; no pipeline coverage ratio and no 'pipeline created' total  
  Gong evidence: 993_payments-and-financial-infrastructure.png, 012_ai-powered-sales-forecasting.png, 1538_revenue-management-software.png · EloState code: src/components/remote-sales/ForecastBoard.tsx, src/components/remote-sales/RemotePipeline.tsx
- **C-DASH-08** [HIGH] Revenue Analytics — PARTIAL. Missing: Forecast view unifies forecast, pipeline trend, funnel and conversion; ops cannot define metrics/targets beyond revenue targets  
  Gong evidence: 1144_press__gong-unveils-new-ai-tools-to-drive-revenue-outcomes-at-the-organizational-level.png, 1528_resources__webinars__unify-your-forecast-data-with-gong.png, 1425_resources__templates__sales-report-template-excel.png · EloState code: src/components/remote-sales/RemotePipeline.tsx, src/components/remote-sales/ForecastBoard.tsx
- **C-DASH-10** [HIGH] Win rate metric breakdown (rep, team, product line) — PARTIAL. Missing: Win/loss breakdown built but off screen (69f5060); Sales Coach KPI close rate per rep is in-person only; no remote win rate by rep/team/product line on screen  
  Gong evidence: 1586_win-rates.png, 1024_press__as-economic-headwinds-grow-stronger-only-24-of-sales-leaders-are-confident-in-their-teams-revenue-forecast.png, 759_customers__case-studies__how-mosai-accelerated-its-growth-in-healthcare-using-gongs-ai-insights.png · EloState code: src/lib/coach/remote/winLoss.ts, src/app/dashboard/sales-coach/kpi/page.tsx
- **C-DEAL-10** [HIGH] Forecast category on deal boards — PARTIAL. Missing: Forecast category is set on the deal panel and totalled on the forecast board, but is not a board column, filter or roll-up (BOARD_COLUMNS has no category).  
  Gong evidence: 1555_sales-pipeline-management-software.png, 011_ai-for-sales-2.png, 022_blog__21-gong-user-secrets.png · EloState code: src/components/remote-sales/RemotePipeline.tsx, src/lib/coach/remote/revenue/dealCategory.ts, src/components/remote-sales/ForecastBoard.tsx
- **C-DEAL-21** [HIGH] Warning: competitor mentioned — PARTIAL. Missing: Not a deal warning; competitor mentions show in Market (manager) and a tracker_heard agent can notify, but nothing flags the deal on the board.  
  Gong evidence: 1551_sales-management-software.png, 1588_zoom-call-recording.png, 678_conversation-intelligence.png · EloState code: src/lib/coach/remote/market.ts, src/components/remote-sales/MarketView.tsx, src/lib/coach/remote/engage/agentSchema.ts
- **C-DEAL-45** [HIGH] Win/loss analysis — PARTIAL. Missing: Not on screen (no component renders it).  
  Gong evidence: 994_pipeline-management-software.png, 1211_prompt-library__learn-from-losses.png, 1551_sales-management-software.png · EloState code: src/lib/coach/remote/winLoss.ts
- **C-ENAB-15** [HIGH] AI Trainer (role-play) — PARTIAL. Missing: Text only; no voice role-play.  
  Gong evidence: 1004_platform__ai-agents-for-revenue-teams.png, 1013_platform__sales-enablement-software.png, 993_payments-and-financial-infrastructure.png · EloState code: src/app/dashboard/sales-coach/roleplay/page.tsx, src/app/api/coach/sales-session/roleplay/route.ts, src/app/dashboard/remote-sales/practice/page.tsx
- **C-ENAB-22** [HIGH] Lessons (courses, micro-learnings, assessments, AI-built courses) — PARTIAL. Missing: No quizzes/assessments and no AI course builder.  
  Gong evidence: 1013_platform__sales-enablement-software.png, 1007_platform__mission-andromeda.png, 1553_sales-onboarding.png · EloState code: src/lib/coach/remote/courses.ts, src/app/api/coach/remote/courses/route.ts, src/components/sales-coach/CourseManager.tsx
- **C-ENG-04** [HIGH] Triggered follow-ups (stage, risk, topic, engagement, call outcome) — PARTIAL. Missing: No trigger on email engagement (no tracking) or on a call's outcome; the follow-up email itself is still sent by hand.  
  Gong evidence: 1561_sales-tracking-software.png, 1556_sales-pipeline-management-software-tools.png, 676_conference-call-transcription-software.png · EloState code: src/lib/coach/remote/engage/agentSchema.ts, src/lib/coach/remote/engage/agents.ts, src/lib/coach/remote/engage/agentTemplates.ts
- **C-ENG-06** [HIGH] Auto-stop flow on reply — PARTIAL. Missing: Replies are not detected automatically: the rep marks 'They replied' (which finishes the enrolment); a reply logged from another tool only shows a notice on the step.  
  Gong evidence: 539_blog__sales-workflow.png · EloState code: src/lib/coach/remote/engage/flows.ts, src/lib/coach/remote/engage/today.ts
- **C-ENG-09** [HIGH] AI-suggested to-dos (No next meeting, Follow up; expiring) — PARTIAL. Missing: No suggestion cards in the to-do queue that expire; 'no next call booked' is a deal warning, not a suggested to-do with one-click accept.  
  Gong evidence: 667_call-recording-software.png, 1556_sales-pipeline-management-software-tools.png, 1585_why-gong.png · EloState code: src/lib/coach/remote/followThrough.ts, src/lib/coach/remote/dealRisk.ts, src/lib/coach/remote/revenue/dealSteps.ts
- **C-ENG-17** [HIGH] Email composer (Templates / Blocks / Inspiration, Call brief + Next steps side panel) — PARTIAL. Missing: No composer with template picker, reusable blocks or 'inspiration'; no call brief / next steps side panel beside the draft.  
  Gong evidence: 994_pipeline-management-software.png, 1014_platform__sales-engagement-software.png, 1574_solutions__sales.png · EloState code: src/components/remote-sales/RemoteEngage.tsx, src/lib/coach/remote/engage/draft.ts, src/app/api/coach/remote/engage/draft
- **C-ENG-18** [HIGH] Email templates, blocks and merge fields — PARTIAL. Missing: No standalone template library and no blocks/snippets; a template exists only as a flow step's text.  
  Gong evidence: 666_call-recording-ringcentral.png, 1538_revenue-management-software.png, 680_customer-retention-management-software.png · EloState code: src/lib/coach/remote/engage/flows.ts
- **C-ENG-23** [HIGH] Do Not Contact flags / opt-outs — PARTIAL. Missing: No visible do-not-contact flag on the contact (deal panel, account); can only be set as a flow step outcome, not marked directly on a contact.  
  Gong evidence: 087_blog__announcing-gong-microsoft-integrations-for-revenue-teams.png, 109_blog__boost-pipeline-growth-gong-anywhere.png · EloState code: src/lib/coach/remote/engage/optOut.ts, src/app/api/coach/remote/engage/enrolments/route.ts
- **C-FCST-05** [HIGH] Forecast roll-ups by team, region, product line — PARTIAL. Missing: Rolls up per rep and team; no region or product line roll-up.  
  Gong evidence: 1556_sales-pipeline-management-software-tools.png, 1539_revenue-operations-software.png, 1548_sales-forecasting-software.png · EloState code: src/lib/coach/remote/revenue/forecast.ts, src/components/remote-sales/ForecastBoard.tsx
- **C-FCST-06** [HIGH] Forecast categories (Commit, Most Likely, Best Case, Key Deals, Must Win, Low Likelihood) — PARTIAL. Missing: Deal categories are Commit / Best case / Pipeline / Omitted, fixed; no Most likely, Key deals, Must win; not configurable.  
  Gong evidence: 1555_sales-pipeline-management-software.png, 1539_revenue-operations-software.png, 744_customers__case-studies__how-gong-forecast-is-helping-tackle-io-shave-40-off-forecasting-time.png · EloState code: src/lib/coach/remote/revenue/dealCategory.ts, src/lib/coach/remote/revenue/forecast.ts
- **C-FCST-19** [HIGH] Forecast risk diagnosis / inspection — PARTIAL. Missing: Board shows deals behind each submitted cell; their warnings aren't flagged on the forecast board.  
  Gong evidence: 671_call-transcription-software.png, 1556_sales-pipeline-management-software-tools.png, 012_ai-powered-sales-forecasting.png · EloState code: src/components/remote-sales/ForecastBoard.tsx, src/lib/coach/remote/dealRisk.ts
- **C-PLAT-02** [HIGH] Gong Revenue Graph — PARTIAL. Missing: Calls, deals (remote_prospects), accounts, contacts and logged activities are linked, but nothing is captured automatically from email or calendar and there is no CRM data (R2, R7); every link is made by a person or the API.  
  Gong evidence: 1012_platform__revenue-graph.png, 993_payments-and-financial-infrastructure.png, 001_home.png · EloState code: src/lib/coach/remote/revenue/accounts.ts, src/lib/coach/remote/revenue/dealRecord.ts, src/lib/coach/remote/dealActivities.ts
- **C-PLAT-08** [HIGH] Gong application suite (Foundation, Engage, Enable, Forecast, Enrich, Activate) — PARTIAL. Missing: Foundation (calls), Engage (manual-send flows), Forecast and Enable (training/practice) exist; Enrich is not built (Engage 00 'Deliberately not built'); Activate is only partial (agents).  
  Gong evidence: 995_platform.png, 1550_sales-leaders.png, 993_payments-and-financial-infrastructure.png · EloState code: src/components/remote-sales/RemoteSalesShell.tsx, src/components/remote-sales/RemoteEngage.tsx, src/components/remote-sales/ForecastBoard.tsx
- **C-PLAT-15** [HIGH] Multi-channel capture: video, phone, email, SMS, calendar, LinkedIn, chat — PARTIAL. Missing: Phone and video are captured via mic/upload, in-person via the door recorder; email, SMS (Google Voice), LinkedIn and chat are only read on demand by the extension for coaching, not stored; no calendar.  
  Gong evidence: 1012_platform__revenue-graph.png, 1551_sales-management-software.png, 1534_revenue-intelligence.png · EloState code: extension-sales/adapters.js, extension-sales/PLATFORM-COVERAGE.md, src/app/api/v1/activities/route.ts
- **C-PLAT-17** [HIGH] Automatic activity mapping to accounts, opportunities and contacts (customizable rules) — PARTIAL. Missing: Calls are linked to deals and speakers to contacts by a person (name suggestion, confirmed by hand, E33); no automatic rule-based association, no customizable rules, no simulate/reassociate (F29.1-F29.4 decided with R2).  
  Gong evidence: 1012_platform__revenue-graph.png, 1551_sales-management-software.png, 1545_sales-coaching-software.png · EloState code: src/lib/coach/remote/speakerMatch.ts, src/components/remote-sales/CallPipelineLink.tsx, src/components/remote-sales/CallContacts.tsx
- **C-PLAT-19** [HIGH] Automatic CRM updates and activity logging — PARTIAL. Missing: No automatic logging into a CRM; a rep pushes one call's brief/next steps to a company webhook, which does not send in production until RSS_WEBHOOK_SIGNING_SECRET is set. EloState's own deal record is updated from calls (brief, next steps).  
  Gong evidence: 993_payments-and-financial-infrastructure.png, 994_pipeline-management-software.png, 1564_salesforce-call-log-recording.png · EloState code: src/app/api/coach/remote/[id]/send-to-crm/route.ts, src/lib/coach/remote/crmExport.ts, src/lib/coach/remote/webhooks.ts
- **C-PLAT-33** [HIGH] Email integration (Gmail, Exchange/Outlook) capture — PARTIAL. Missing: No Gmail/Exchange sync (revenue R7 'Email capture: None', open). The extension reads the open Gmail/Outlook thread for coaching only; emails reach a deal only when another tool posts them to /api/v1/activities.  
  Gong evidence: 005_about-collective.png, 1541_sales-analytics-software.png, 1561_sales-tracking-software.png · EloState code: extension-sales/adapters.js, src/app/api/v1/activities/route.ts
- **C-PLAT-52** [HIGH] Public API and developer program — PARTIAL. Missing: Public REST API (calls, deals, accounts, contacts, users, stats, scores, coaching, library, todos, flows, meetings, activities, audit) with hashed company keys, rate limits, IP allowlists and usage report is built; OAuth apps and a developer/partner programme are not (Engage 00 E7 'OAuth apps come later').  
  Gong evidence: 1012_platform__revenue-graph.png, 016_become-a-developer-page.png, 693_customers__case-studies__appsflyer-cuts-meeting-prep-time-by-50-with-gong-ai.png · EloState code: src/app/api/v1, src/lib/api/publicApi.ts, src/lib/api/apiReference.ts
- **C-SEC-07** [HIGH] GDPR / CCPA compliance — PARTIAL. Missing: Legal erasure by phone, email or client label (§3.1.1) and retention settings are built; no self-serve data export for a person, and no GDPR/CCPA compliance statement drafted (privacy page defers to counsel).  
  Gong evidence: 1015_platform__trust.png, 975_legal__privacy-policy.png, 993_payments-and-financial-infrastructure.png · EloState code: src/lib/coach/remote/erasure.ts, src/components/sales-coach/ProtectionSettings.tsx, src/app/privacy/page.tsx
- **C-SEC-15** [HIGH] Redaction (custom, PHI) — PARTIAL. Missing: Transcript-only: number redaction (on, 9+ digits) and optional health-detail redaction; no audio redaction, no custom redaction rules, names/conditions not covered (gap-status F33.3/F33.4 open).  
  Gong evidence: 1015_platform__trust.png, 1170_press__unlocking-the-trust-barrier-new-gong-research.png, 735_customers__case-studies__how-experian-boosted-win-rates-by-25-and-achieved-sustainable-growth-with-gong-s-ai-insights.png · EloState code: src/lib/coach/remote/redact.ts, src/lib/coach/remote/redactHealth.ts, src/components/remote-sales/HealthRedactionPanel.tsx
- **C-SEC-18** [HIGH] Exclusion lists and delete by email/phone — PARTIAL. Missing: Delete by email/phone/client label is built (admin-confirmed legal erasure); exclusion lists by domain/email/meeting title are not (gap-status F33.8: calendar/bot decision).  
  Gong evidence: 114_blog__call-recording-questions.png, 547_blog__security-best-practices-for-the-gong-revenue-ai-os.png · EloState code: src/lib/coach/remote/erasure.ts, src/app/api/coach/remote/erasure

## CORE / HIGH — DECIDED-NOT or BLOCKED-EXTERNAL (founder decisions) (13)

- **C-CI-01** [CORE] Automatic recording of scheduled meetings (auto-join recorder bot) — DECIDED-NOT. Missing: No calendar-driven bot joins Zoom/Meet/Teams; capture is the rep's live mic+tab-audio or a file upload.  
  Gong evidence: 015_auto-dialer-software.png, 1546_sales-enablement-software.png, 1551_sales-management-software.png · EloState code: docs/rss/docs/00-OPEN-DECISIONS.md
- **C-PLAT-18** [CORE] Bi-directional CRM sync (Salesforce, Microsoft Dynamics, HubSpot) — DECIDED-NOT. Missing: No CRM sync of any kind.  
  Gong evidence: 1583_voice-of-customer-software.png, 1568_solutions__financial-services.png, 993_payments-and-financial-infrastructure.png · EloState code: src/app/api/coach/remote/[id]/send-to-crm/route.ts
- **C-DEAL-15** [HIGH] Update CRM from the deal board / panel (bi-directional field sync) — DECIDED-NOT. Missing: No CRM field write-back; EloState is the record (fields edited in-app). One-way 'Send to CRM' webhook only.  
  Gong evidence: 731_customers__case-studies__how-bluegraces-reps-got-an-88-lift-in-reply-rates-using-gong-engage.png, 719_customers__case-studies__health-and-safety-institute-4x-forecasting-efficiency-with-gong.png, 757_customers__case-studies__how-mantl-improved-forecasting-collaboration-and-pipeline-growth-with-the-gong-revenue-ai-platf.png · EloState code: src/lib/coach/remote/crmExport.ts
- **C-ENAB-10** [HIGH] Natural-language scorecard criteria — DECIDED-NOT. Missing: Managers can't describe criteria to score against.  
  Gong evidence: 695_customers__case-studies__atlassian-build-vs-buy-boost-meddpicc-use.png · EloState code: —
- **C-ENG-12** [HIGH] Dialer (in-app click-to-call with outcome and note) — BLOCKED-EXTERNAL. Missing: No in-app dialer or recorded dialer call.  
  Gong evidence: 015_auto-dialer-software.png, 667_call-recording-software.png, 1014_platform__sales-engagement-software.png · EloState code: src/lib/coach/remote/engage/flows.ts, src/components/remote-sales/RemoteEngage.tsx
- **C-PLAT-21** [HIGH] Salesforce integration / Gong for Salesforce app (AppExchange) — DECIDED-NOT. Missing: No Salesforce connector or AppExchange app.  
  Gong evidence: 993_payments-and-financial-infrastructure.png, 669_call-software.png, 678_conversation-intelligence.png · EloState code: —
- **C-PLAT-22** [HIGH] HubSpot integration — DECIDED-NOT. Missing: No HubSpot connector.  
  Gong evidence: 669_call-software.png, 1538_revenue-management-software.png, 759_customers__case-studies__how-mosai-accelerated-its-growth-in-healthcare-using-gongs-ai-insights.png · EloState code: —
- **C-PLAT-28** [HIGH] Zoom integration and Gong app for Zoom — DECIDED-NOT. Missing: No Zoom app or recording import; a Zoom call is coached through the laptop mic or uploaded as a file.  
  Gong evidence: 678_conversation-intelligence.png, 1575_solutions__tech.png, 1004_platform__ai-agents-for-revenue-teams.png · EloState code: src/components/sales-coach/SessionRecordingUpload.tsx, src/components/sales-coach/LiveCoachingPanel.tsx
- **C-PLAT-32** [HIGH] Calendar integration (Google Workspace, Office 365) to find scheduled calls — DECIDED-NOT. Missing: No Google/Office 365 calendar connection; the Pipeline calendar shows only booked next-call dates entered in EloState, and ics.ts only exports.  
  Gong evidence: 005_about-collective.png, 666_call-recording-ringcentral.png, 986_marketing.png · EloState code: src/lib/coach/remote/ics.ts, src/components/remote-sales/RemoteCalendar.tsx
- **C-PLAT-34** [HIGH] Web-conferencing integrations (Webex, GoToMeeting, Google Meet, etc.) — DECIDED-NOT. Missing: No Webex/GoToMeeting/Meet integrations; mic or file upload only.  
  Gong evidence: 005_about-collective.png, 986_marketing.png, 1078_press__gong-io-raises-6m-in-series-a-to-pioneer-sales-conversation-intelligence-software.png · EloState code: src/components/sales-coach/SessionRecordingUpload.tsx
- **C-PLAT-35** [HIGH] Telephony and dialer integrations (RingCentral, Fuze, telephony API) — DECIDED-NOT. Missing: No RingCentral/dialer/telephony import; Engage call steps open the phone's own dialer (tel:).  
  Gong evidence: 005_about-collective.png, 666_call-recording-ringcentral.png, 1032_press__fuze-announces-gong-ai-integration-to-deliver-insights-from-sales-calls.png · EloState code: src/app/api/v1/calls/route.ts, src/lib/api/publicApiUpload.ts
- **C-PLAT-54** [HIGH] Open APIs and webhooks — BLOCKED-EXTERNAL. Missing: Webhooks (session.scored/closed, deal.closed/created/stage_changed, agent.ran, call.to_crm) are built but deliveries only queue in production.  
  Gong evidence: 1012_platform__revenue-graph.png, 442_blog__sales-ai-tools.png, 445_blog__sales-automation.png · EloState code: src/app/api/v1, src/lib/coach/remote/webhooks.ts, src/app/api/coach/remote/webhooks
- **C-SEC-32** [HIGH] Single sign-on and sign-in methods (identity providers, disable password login) — BLOCKED-EXTERNAL. Missing: Google/Microsoft sign-in built but hidden until configured; no SAML/OIDC SSO with Okta etc.; no 'disable password login'.  
  Gong evidence: 442_blog__sales-ai-tools.png, 547_blog__security-best-practices-for-the-gong-revenue-ai-os.png · EloState code: src/components/auth/OAuthButtons.tsx, src/lib/auth/oauthProviders.ts

## MEDIUM / LOW — MISSING (109)

- **C-AI-05** [MEDIUM] Brief time frame selection — MISSING. Missing: Deal/account briefs always read the newest calls; no 30-day / 6-month window picker  
  Gong evidence: 308_blog__how-to-use-ai-briefer-win-more-customers.png · EloState code: src/lib/coach/remote/revenue/accountBrief.ts, src/lib/coach/remote/revenue/dealBriefRun.ts
- **C-AI-39** [MEDIUM] Ask anything about a contact — MISSING. Missing: No Ask or brief on a contact (contact briefs 'later', Revenue menu row 12)  
  Gong evidence: 014_ask-anything.png, 1064_press__gong-introduces-industrys-first-ai-ask-anything-solution-for-individual-contacts.png, 479_blog__sales-engagement-trust-gong-engage.png · EloState code: —
- **C-AI-41** [MEDIUM] Ask Anything on the home page — MISSING. Missing: No Ask box on Today or the Calls home  
  Gong evidence: 1555_sales-pipeline-management-software.png · EloState code: src/components/remote-sales/RemoteToday.tsx, src/components/remote-sales/RemoteCallsHome.tsx
- **C-ACCT-07** [MEDIUM] Churn risk detection and alerts — MISSING. Missing: No churn-risk detection; no customer/renewal concept.  
  Gong evidence: 993_payments-and-financial-infrastructure.png, 008_account-management-software.png, 1547_sales-engagement-platform.png · EloState code: —
- **C-ACCT-09** [MEDIUM] Expansion / upsell / cross-sell opportunity detection — MISSING. Missing: No upsell/cross-sell detection.  
  Gong evidence: 993_payments-and-financial-infrastructure.png, 008_account-management-software.png, 681_customer-success-software.png · EloState code: —
- **C-ACCT-12** [MEDIUM] AI account research before outreach — MISSING. Missing: No external research on a prospect before outreach; briefs read own calls only.  
  Gong evidence: 1374_resources__guides__the-revenue-jobs-to-be-done-guide.png, 327_blog__in-a-tough-economy-is-a-revenue-ai-operating-system-the-competitive-advantage-gtm-needs.png, 288_blog__how-snowflake-leads-a-next-gen-sales-development-organization.png · EloState code: —
- **C-ACCT-13** [MEDIUM] Contact activity timeline — MISSING. Missing: No contact page or per-contact activity timeline.  
  Gong evidence: 014_ask-anything.png, 479_blog__sales-engagement-trust-gong-engage.png · EloState code: src/app/api/coach/remote/contacts/[cid]/route.ts
- **C-DEAL-03** [MEDIUM] Deal list sorting (Newest AI to-dos, Amount, Close date, Engagement) — MISSING. Missing: No user-selectable sort on the board (amount, close date, engagement, newest to-dos); rows are grouped by stage in list order.  
  Gong evidence: 165_blog__deal-management-software.png · EloState code: src/lib/coach/remote/revenue/dealBoard.ts
- **C-DEAL-06** [MEDIUM] Activity timeline column (dot timeline) — MISSING. Missing: No per-deal activity dot timeline column; only Last call and Next call dates.  
  Gong evidence: 012_ai-powered-sales-forecasting.png, 1575_solutions__tech.png, 1555_sales-pipeline-management-software.png · EloState code: src/components/remote-sales/DealBoard.tsx
- **C-DEAL-09** [MEDIUM] Manager notes field on deals — MISSING. Missing: No free-text deal / manager notes field (remote_prospect_events kinds have no note; 0412). Only per-playbook-element notes exist.  
  Gong evidence: 1555_sales-pipeline-management-software.png, 744_customers__case-studies__how-gong-forecast-is-helping-tackle-io-shave-40-off-forecasting-time.png, 235_blog__gong-on-gong-expedite-call-review-process-ask-anything.png · EloState code: src/components/remote-sales/RemotePipeline.tsx, src/components/remote-sales/DealPlaybook.tsx
- **C-DEAL-13** [MEDIUM] Deal type tags (New Business / Upsell) — MISSING. Missing: No deal type (New business / Upsell / Renewal) field or tag; only lead source and stage.  
  Gong evidence: 085_blog__angelique-slagle-you-are-ready-even-if-you-dont-think-so.png · EloState code: src/components/remote-sales/RemotePipeline.tsx
- **C-DEAL-14** [MEDIUM] Tracker column / tracker stats on Deal Boards (synced to CRM) — MISSING. Missing: No tracker column or tracker stats on the board; trackers only feed win/loss (off screen) and agents.  
  Gong evidence: 340_blog__introducing-generation-3-conversation-understanding.png, 053_blog__a-4-step-framework-to-drive-effective-change-management-programs.png, 202_blog__get-more-roi-out-of-your-sales-kickoff.png · EloState code: src/components/remote-sales/DealBoard.tsx, src/lib/coach/remote/winLoss.ts
- **C-ENAB-39** [MEDIUM] Sales readiness benchmarking — MISSING. Missing: No new-rep vs top-performer readiness view.  
  Gong evidence: 1553_sales-onboarding.png, 675_complete-sales-coaching.png, 546_blog__sdr-to-ae-transition-with-ai.png · EloState code: —
- **C-ENG-11** [MEDIUM] AI task prioritization (to-dos ranked by buying signals and revenue impact) — MISSING. Missing: Steps are sorted by due time; no score by buying signal or deal value.  
  Gong evidence: 1542_sales-automation-software.png, 078_blog__ai-sales-task-prioritization.png · EloState code: src/components/remote-sales/RemoteEngage.tsx
- **C-ENG-28** [MEDIUM] AI lead scoring — MISSING. Missing: No lead or opportunity score.  
  Gong evidence: 1542_sales-automation-software.png, 1246_resources__guides__6-ways-to-shorten-sales-cycles-and-drive-more-growth-multithreading.png, 760_customers__case-studies__how-motork-boosted-sales-productivity-with-gongs-ai-driven-solutions.png · EloState code: —
- **C-ENG-29** [MEDIUM] Prospecting tool / target accounts from buying signals — MISSING. Missing: No prospecting / target-account list.  
  Gong evidence: 1540_sales-acceleration-software.png, 1086_press__gong-launches-new-ai-powered-system-to-boost-deal-win-rates-and-seller-productivity.png, 074_blog__ai-prospecting-needs-better-data.png · EloState code: —
- **C-ENG-42** [MEDIUM] Rephrase email / adjust tone with Gong AI — MISSING. Missing: No rephrase or tone control on the email draft (only a free-text textarea and a one-shot AI draft).  
  Gong evidence: 109_blog__boost-pipeline-growth-gong-anywhere.png, 221_blog__gong-engage-sales-engagement-tips.png · EloState code: src/components/remote-sales/RemoteEngage.tsx
- **C-ENG-52** [MEDIUM] Scheduling integrations in Engage flows (Chili Piper, Calendly) — MISSING. Missing: No scheduling-link integration.  
  Gong evidence: 336_blog__integration-partners-amplify-the-benefits-of-gong-engage.png · EloState code: —
- **C-ENG-53** [MEDIUM] Scripts (persona-based call scripts) — MISSING. Missing: No call-script library by persona.  
  Gong evidence: 479_blog__sales-engagement-trust-gong-engage.png · EloState code: —
- **C-PLAT-27** [MEDIUM] Gong Collective integration ecosystem (100+ to 300+ integrations) — MISSING. Missing: No integration marketplace or partner connectors; integration is via EloState's public API, MCP server and webhooks only.  
  Gong evidence: 992_partnerships__microsoft.png, 975_legal__privacy-policy.png, 1012_platform__revenue-graph.png · EloState code: src/app/api/v1, src/lib/coach/remote/webhooks.ts, src/lib/api/apiReference.ts
- **C-SEC-02** [MEDIUM] ISO/IEC 27001 / 27017 / 27018 / 27701 — MISSING. Missing: No ISO 27001/27017/27018/27701 attestation or certification.  
  Gong evidence: 1015_platform__trust.png, 1575_solutions__tech.png, 1566_solutions.png · EloState code: src/app/privacy/page.tsx
- **C-SEC-24** [MEDIUM] Data Processing Addendum — MISSING. Missing: No Data Processing Addendum or SCCs; terms page has no DPA.  
  Gong evidence: 981_legal__supplier-code-of-conduct.png, 982_legal__terms-and-conditions.png, 983_legal__terms-and-conditions-aws-marketplace.png · EloState code: src/app/terms/page.tsx
- **C-AI-03** [LOW] AI Trackers attached to briefs — MISSING. Missing: Brief templates are free-text questions; trackers cannot be attached to fetch snippets into a brief  
  Gong evidence: 308_blog__how-to-use-ai-briefer-win-more-customers.png · EloState code: src/components/remote-sales/BriefTemplatesManager.tsx
- **C-AI-04** [LOW] Brief preview — MISSING. Missing: No preview of a brief template's output before saving; it only runs from a call page  
  Gong evidence: 308_blog__how-to-use-ai-briefer-win-more-customers.png · EloState code: src/components/remote-sales/BriefTemplatesManager.tsx
- **C-AI-17** [LOW] Recurring AI Builder reports — MISSING. Missing: No scheduled/recurring AI reports on plays  
  Gong evidence: 365_blog__manufacturing-sales-enablement-ai-prompt-templates.png · EloState code: —
- **C-AI-25** [LOW] Agent files (documents as execution context) — MISSING. Missing: Agents cannot take uploaded documents as context  
  Gong evidence: 210_blog__gong-agent-builder-revenue-signals-action.png · EloState code: —
- **C-AI-27** [LOW] Incremental agent updates (process only what changed) — MISSING. Missing: Briefs regenerate from all calls when stale; no incremental processing of only what changed  
  Gong evidence: 210_blog__gong-agent-builder-revenue-signals-action.png · EloState code: src/lib/coach/remote/revenue/dealBriefRun.ts
- **C-AI-54** [LOW] Prompt library: Account Growth & Prospecting prompts — MISSING. Missing: No account growth / prospecting prompts; no account-scope library  
  Gong evidence: 1187_prompt-library__build-an-account-growth-plan.png, 1214_prompt-library__plan-multithreaded-prospecting-into-an-active-account.png, 1210_prompt-library__identify-expansion-opportunities.png · EloState code: src/lib/coach/remote/promptLibrary.ts
- **C-AI-59** [LOW] Accelerate pipeline agent — MISSING. Missing: No pipeline-acceleration (new-lead follow-up) agent; no lead/inbound trigger  
  Gong evidence: 682_customers.png · EloState code: —
- **C-ACCT-08** [LOW] Renewal alert with AI-drafted email — MISSING. Missing: No renewal dates or renewal alerts.  
  Gong evidence: 680_customer-retention-management-software.png, 1551_sales-management-software.png, 1560_sales-team-productivity-software.png · EloState code: —
- **C-ACCT-18** [LOW] Contact notes — MISSING. Missing: No contact notes.  
  Gong evidence: 097_blog__b2b-sales-process.png · EloState code: —
- **C-ACCT-19** [LOW] External account signals (financial data, news, buying group, job history) — MISSING. Missing: No external signals (news, financials, hires).  
  Gong evidence: 195_blog__from-guesswork-to-gospel-how-we-made-our-forecast-boring-and-15-more-accurate.png, 209_blog__gong-acquires-rightbound-to-add-account-and-contact-data.png · EloState code: —
- **C-ACCT-20** [LOW] Renewals Closing This Quarter view with warnings — MISSING. Missing: No renewals view.  
  Gong evidence: 400_blog__predicting-churn.png · EloState code: —
- **C-ACCT-22** [LOW] Whitespace analysis — MISSING. Missing: No whitespace analysis.  
  Gong evidence: 1567_solutions__customer-success.png, 313_blog__how-to-use-gong-to-drive-more-renewals-and-upsells.png · EloState code: —
- **C-COM-05** [LOW] In-product agent cost estimate — MISSING. Missing: No cost estimate when configuring an agent.  
  Gong evidence: 543_blog__scaling-revenue-ai-gong-credits.png · EloState code: —
- **C-COM-08** [LOW] Premium Support tier by ticket volume — MISSING. Missing: No premium support tier; support is email plus in-product feedback.  
  Gong evidence: 974_legal__premium-support-terms-and-conditions-level-3.png, 971_legal__premium-support-terms-and-conditions.png, 972_legal__premium-support-terms-and-conditions-level-1.png · EloState code: src/app/help/page.tsx
- **C-COM-09** [LOW] Support SLAs (faster / fastest response, live triage SLA) — MISSING. Missing: No support SLAs; support is email plus in-product feedback.  
  Gong evidence: 971_legal__premium-support-terms-and-conditions.png, 972_legal__premium-support-terms-and-conditions-level-1.png, 973_legal__premium-support-terms-and-conditions-level-2.png · EloState code: src/app/help/page.tsx
- **C-COM-10** [LOW] Prioritized routing and dedicated escalation path — MISSING. Missing: No prioritized routing / escalation path; support is email plus in-product feedback.  
  Gong evidence: 971_legal__premium-support-terms-and-conditions.png, 972_legal__premium-support-terms-and-conditions-level-1.png, 973_legal__premium-support-terms-and-conditions-level-2.png · EloState code: src/app/help/page.tsx
- **C-COM-11** [LOW] Live Zoom Triage — MISSING. Missing: No live triage sessions; support is email plus in-product feedback.  
  Gong evidence: 971_legal__premium-support-terms-and-conditions.png, 972_legal__premium-support-terms-and-conditions-level-1.png, 973_legal__premium-support-terms-and-conditions-level-2.png · EloState code: src/app/help/page.tsx
- **C-COM-13** [LOW] Senior technical expertise / reactive coverage — MISSING. Missing: No senior technical support pool; support is email plus in-product feedback.  
  Gong evidence: 971_legal__premium-support-terms-and-conditions.png, 972_legal__premium-support-terms-and-conditions-level-1.png, 973_legal__premium-support-terms-and-conditions-level-2.png · EloState code: src/app/help/page.tsx
- **C-COM-15** [LOW] Implementation packages per product — MISSING. Missing: No implementation packages.  
  Gong evidence: 1179_professional-services-and-education-offerings-fy27.png, 1180_professional-services-education-offerings.png, 977_legal__professional-services-education-offerings.png · EloState code: —
- **C-COM-16** [LOW] Managed Services — MISSING. Missing: No managed services.  
  Gong evidence: 977_legal__professional-services-education-offerings.png, 1179_professional-services-and-education-offerings-fy27.png, 1180_professional-services-education-offerings.png · EloState code: —
- **C-COM-17** [LOW] Data migration services (incl. from Outreach/Salesloft to Engage) — MISSING. Missing: No import from Outreach/Salesloft or Gong; only bulk team CSV upload.  
  Gong evidence: 977_legal__professional-services-education-offerings.png, 1179_professional-services-and-education-offerings-fy27.png, 1180_professional-services-education-offerings.png · EloState code: src/app/api/team/import
- **C-COM-18** [LOW] Upgrade packages — MISSING. Missing: No upgrade packages.  
  Gong evidence: 1179_professional-services-and-education-offerings-fy27.png · EloState code: —
- **C-COM-19** [LOW] Gong Academy / customer education and certification — MISSING. Missing: No customer academy or certification; help page and first-week checklist only (rep training content in Remote Sales -> Training is sales skill, not product education).  
  Gong evidence: 975_legal__privacy-policy.png, 1581_training-and-education.png, 1180_professional-services-education-offerings.png · EloState code: src/app/help/page.tsx, src/lib/coach/remote/gettingStarted.ts
- **C-COM-20** [LOW] Gong Community / Visioneers / advocacy program — MISSING. Missing: No community / advocacy programme.  
  Gong evidence: 010_advocacy-program.png, 1581_training-and-education.png, 975_legal__privacy-policy.png · EloState code: —
- **C-COM-21** [LOW] Gong Partner Network / Partner Portal / SI partners — MISSING. Missing: No partner network / portal.  
  Gong evidence: 1021_press__40-new-ecosystem-partners.png, 1054_press__gong-expands-to-europe-in-response-to-high-demand.png, 1046_press__gong-appoints-simon-frey-as-chief-customer-officer-as-global-customer-base-surpasses-5-000.png · EloState code: —
- **C-COM-22** [LOW] Marketplace purchasing (Microsoft, Azure, AWS) — MISSING. Missing: No cloud marketplace listing.  
  Gong evidence: 983_legal__terms-and-conditions-aws-marketplace.png, 984_legal__terms-and-conditions-azure-marketplace.png, 992_partnerships__microsoft.png · EloState code: —
- **C-COM-26** [LOW] Customer Office / dedicated account team — MISSING. Missing: No dedicated account team.  
  Gong evidence: 1224_relx.png, 1046_press__gong-appoints-simon-frey-as-chief-customer-officer-as-global-customer-base-surpasses-5-000.png, 217_blog__gong-customer-manifesto-architecting-outcomes-with-our-customers.png · EloState code: —
- **C-COM-27** [LOW] Private equity practice — MISSING. Missing: No private-equity practice.  
  Gong evidence: 1178_private-equity-practice.png, 356_blog__less-but-better-financial-services.png, 216_blog__gong-collective-shaping-revenue-ai.png · EloState code: —
- **C-COM-28** [LOW] Marketing resources (Gong Labs research, Reveal podcast, The Edge newsletter, templates, webinars, glossary) — MISSING. Missing: No research/podcast/newsletter/webinar programme.  
  Gong evidence: 014_ask-anything.png, 667_call-recording-software.png, 001_home.png · EloState code: —
- **C-COM-29** [LOW] Assessments (Revenue Intelligence Maturity, AI readiness, seller AI fluency) — MISSING. Missing: No maturity or AI-readiness assessments.  
  Gong evidence: 1535_revenue-intelligence-assessment.png, 1225_resources.png, 1410_resources__templates__gong-valentines-day-card-templates.png · EloState code: —
- **C-COM-32** [LOW] Gong Center of Excellence (senior advisors to executive leaders) — MISSING. Missing: No center of excellence.  
  Gong evidence: 429_blog__revenue-leaders-heres-how-to-take-a-more-strategic-approach-to-evaluating-your-revenue-tech-stack.png · EloState code: —
- **C-COM-33** [LOW] Industry solutions — MISSING. Missing: No industry solution pages; product is tuned to door-to-door (AT&T fiber rubric) and phone/video sales.  
  Gong evidence: 1566_solutions.png, 1225_resources.png, 1410_resources__templates__gong-valentines-day-card-templates.png · EloState code: —
- **C-COM-35** [LOW] Partner data platforms purchasable through Gong at a discount — MISSING. Missing: No discounted partner data platforms.  
  Gong evidence: 336_blog__integration-partners-amplify-the-benefits-of-gong-engage.png · EloState code: —
- **C-CI-107** [LOW] Slides panel (shared slides detected with timestamps) — MISSING. Missing: No slides panel (no screen capture).  
  Gong evidence: 224_blog__gong-for-onboarding.png · EloState code: —
- **C-CI-110** [LOW] Conversation power dynamics (who is in charge of the conversation) — MISSING. Missing: No 'who is in charge of the conversation' read.  
  Gong evidence: 352_blog__leading-from-the-front-how-revenue-leaders-at-paypal-wayfair-and-twilio-drive-transformational-change-using-ai.png · EloState code: —
- **C-CI-39** [LOW] Search slides used in customer calls — MISSING. Missing: No slide/screen capture, so nothing to search.  
  Gong evidence: 986_marketing.png, 053_blog__a-4-step-framework-to-drive-effective-change-management-programs.png · EloState code: —
- **C-CI-53** [LOW] Tracker Optimize / Performance review — MISSING. Missing: No tracker optimisation or hit-accuracy review (marking hits right/wrong).  
  Gong evidence: 212_blog__gong-ai-announcements-drive-consistency-and-growth.png · EloState code: —
- **C-CI-56** [LOW] Customer-editable topic titles (planned) — MISSING. Missing: Topic labels are the AI's; customers cannot rename topics.  
  Gong evidence: 251_blog__gongs-topic-detection-technology-is-issued-a-patent.png · EloState code: —
- **C-CI-68** [LOW] Webcam usage — MISSING. Missing: No video capture, so no webcam usage stat.  
  Gong evidence: 316_blog__how-video-really-impacts-remote-sales-in-2020-according-to-data.png, 307_blog__how-to-turn-a-field-sales-rep-into-an-inside-sales-rep.png, 510_blog__sales-presentation.png · EloState code: —
- **C-CI-81** [LOW] Add a feature request from a transcript — MISSING. Missing: No 'add a feature request' from a transcript line.  
  Gong evidence: 986_marketing.png, 118_blog__carl-eschenbach-the-secret-to-sustaining-rapid-growth.png · EloState code: —
- **C-CS-10** [LOW] Gong Labs Trends (cross-customer conversation trends) — MISSING. Missing: No cross-customer trend data  
  Gong evidence: 1582_trends.png, 231_blog__gong-labs-trends-june-2026-ai-vs-jobs.png, 052_blog__94-of-buyers-use-ai-before-they-talk-to-you.png · EloState code: —
- **C-CS-11** [LOW] Churn root-cause analysis — MISSING. Missing: No churn concept on accounts; only ad-hoc Ask  
  Gong evidence: 042_blog__5-reasons-to-introduce-customer-success-teams-to-gong.png · EloState code: —
- **C-CS-12** [LOW] Tagado AI feedback analytics (surveys, feedback, conversations) — MISSING. Missing: No survey/feedback analytics in the sales product  
  Gong evidence: 246_blog__gong-tagado-ai-innovation.png · EloState code: —
- **C-DASH-16** [LOW] Activity by account chart (emails, calls, meetings by tier) — MISSING. Missing: No account tiers and no activity-by-account chart  
  Gong evidence: 383_blog__new-product-announcements-gong-revenue-ai-operating-system.png · EloState code: —
- **C-DASH-17** [LOW] Create pipeline from a dashboard — MISSING. Missing: No action from a dashboard to start pipeline work  
  Gong evidence: 418_blog__remove-data-silos-gong-revenue-analytics.png · EloState code: —
- **C-DASH-18** [LOW] Cross-entity analytics — MISSING. Missing: No cross-entity analytics builder  
  Gong evidence: 233_blog__gong-named-a-leader-in-the-2025-gartner-magic-quadrant-for-revenue-action-orchestration.png · EloState code: —
- **C-DASH-22** [LOW] Product usage vs performance correlation — MISSING. Missing: No customer product-usage data  
  Gong evidence: 233_blog__gong-named-a-leader-in-the-2025-gartner-magic-quadrant-for-revenue-action-orchestration.png · EloState code: —
- **C-DEAL-26** [LOW] Missing-contract alert — MISSING. Missing: No contract/document existence check on deals.  
  Gong evidence: 1141_press__gong-unveils-centralized-platform-for-revenue-teams.png · EloState code: src/lib/coach/remote/dealRisk.ts
- **C-DEAL-27** [LOW] Warning: champion left the company — MISSING. Missing: No contact job-change data (no enrichment).  
  Gong evidence: 507_blog__sales-pipeline-tracking.png · EloState code: —
- **C-DEAL-54** [LOW] Contact role-change reminder — MISSING. Missing: No contact role-change data.  
  Gong evidence: 1141_press__gong-unveils-centralized-platform-for-revenue-teams.png, 445_blog__sales-automation.png · EloState code: —
- **C-DEAL-63** [LOW] Deal CRM tab with personal custom fields — MISSING. Missing: No personal custom fields on deals.  
  Gong evidence: 466_blog__sales-data-strategy.png · EloState code: —
- **C-DEAL-65** [LOW] Deal activity heat map (most active deals) — MISSING. Missing: No deal activity heat map.  
  Gong evidence: 538_blog__sales-training-plan.png · EloState code: —
- **C-DEAL-69** [LOW] Document / content engagement tracking — MISSING. Missing: No proposal/document engagement tracking; only call share-link open counts.  
  Gong evidence: 321_blog__identify-account-champions-with-ai.png, 445_blog__sales-automation.png · EloState code: supabase/migrations/0400_share_link_list.sql
- **C-DEAL-70** [LOW] Hidden detractor flagging — MISSING. Missing: No detractor detection.  
  Gong evidence: 264_blog__healthcare-sales-clinical-leader-deal-veto.png · EloState code: —
- **C-DEAL-77** [LOW] Tracker-gated stage progression checklist — MISSING. Missing: Stages can be set freely; no checklist gating stage moves.  
  Gong evidence: 688_customers__case-studies__addepar-leaders-increase-sales-efficiency-with-gong.png · EloState code: src/lib/coach/remote/revenue/stageIds.ts
- **C-ENAB-05** [LOW] Manager coaching insight callout — MISSING. Missing: No written insight like 'great at listening, should give more feedback'; the metrics table shows the numbers and trend arrows only.  
  Gong evidence: 1553_sales-onboarding.png, 1562_sales-training.png · EloState code: —
- **C-ENAB-11** [LOW] AI Scorecard baseline-start scoring — MISSING. Missing: Scores are built up from hits; no baseline start.  
  Gong evidence: 695_customers__case-studies__atlassian-build-vs-buy-boost-meddpicc-use.png · EloState code: —
- **C-ENAB-36** [LOW] Predicted improvement callout on coaching recommendations — MISSING. Missing: No predicted-improvement statement.  
  Gong evidence: 675_complete-sales-coaching.png · EloState code: —
- **C-ENG-21** [LOW] AI best time / channel / message recommendations — MISSING. Missing: No send-time, channel or message recommendation.  
  Gong evidence: 1564_salesforce-call-log-recording.png, 008_account-management-software.png, 669_call-software.png · EloState code: —
- **C-ENG-45** [LOW] Embedded partner signals in Engage (intent, website and LinkedIn insights) — MISSING. Missing: No partner intent / website / LinkedIn signals.  
  Gong evidence: 215_blog__gong-collective-integrations-july-2026.png, 479_blog__sales-engagement-trust-gong-engage.png · EloState code: —
- **C-ENG-48** [LOW] Outreach text snippet suggestions from historical wins — MISSING. Missing: No snippet suggestions in outreach.  
  Gong evidence: 528_blog__sales-strategy-b2b.png · EloState code: —
- **C-ENG-50** [LOW] Re-engaged contact alert ("is back") — MISSING. Missing: No alert when a quiet contact re-engages.  
  Gong evidence: 448_blog__sales-cadence.png · EloState code: —
- **C-FCST-13** [LOW] Gong Forecast Essentials and Forecast packages — MISSING. Missing: No separate forecast package/SKU (pricing, not a feature).  
  Gong evidence: 1011_platform__revenue-forecasting-software.png · EloState code: —
- **C-FCST-17** [LOW] Renewal / retention forecasting — MISSING. Missing: No renewal/retention forecast.  
  Gong evidence: 680_customer-retention-management-software.png, 1567_solutions__customer-success.png, 1020_press__2023-golden-gong-awards.png · EloState code: —
- **C-FCST-21** [LOW] AI forecast recommendations — MISSING. Missing: No AI forecast recommendations.  
  Gong evidence: 1541_sales-analytics-software.png, 1561_sales-tracking-software.png · EloState code: —
- **C-FCST-26** [LOW] Forecast heat map of the revenue organization — MISSING. Missing: No heat map.  
  Gong evidence: 737_customers__case-studies__how-fast-growing-data-and-ai-governance-platform-atlan-accelerated-growth-and-improved-forecast.png · EloState code: —
- **C-FCST-28** [LOW] Sandbagging / hero-commit detection — MISSING. Missing: No sandbagging detection.  
  Gong evidence: 277_blog__how-ai-can-make-sales-managers-your-biggest-force-multiplier.png · EloState code: —
- **C-PLAT-04** [LOW] Revenue Harness Architect (research agents build winning blueprints) — MISSING. Missing: No research agent that studies top performers and writes a structured blueprint (goals, steps, failure patterns). Playbooks (MEDDICC/BANT/SPICED/custom) are fixed templates, not mined from winners.  
  Gong evidence: 245_blog__gong-revenue-harness.png · EloState code: —
- **C-PLAT-11** [LOW] Gong Missions launch cadence (Mission Big Dipper, Mission Callisto) — MISSING. Missing: No named launch cadence / release programme.  
  Gong evidence: 1007_platform__mission-andromeda.png, 1008_platform__mission-big-dipper.png, 1009_platform__mission-callisto.png · EloState code: —
- **C-PLAT-24** [LOW] Salesforce Agentforce bi-directional integration — MISSING. Missing: No Agentforce integration.  
  Gong evidence: 1065_press__gong-introduces-model-context-protocol-mcp-support-to-unify-enterprise-ai-agents-from-hubspot-microsoft-salesforc.png · EloState code: —
- **C-PLAT-37** [LOW] Content platform integrations (Highspot, Seismic) — MISSING. Missing: No Highspot/Seismic integration.  
  Gong evidence: 1571_solutions__revenue-enablement.png, 1573_solutions__revenue-operations.png, 1012_platform__revenue-graph.png · EloState code: —
- **C-PLAT-38** [LOW] Sales-tech integrations (6sense intent, Clay, ZoomInfo, Outreach, Salesloft, Clari) — MISSING. Missing: No 6sense/Clay/ZoomInfo/Outreach/Salesloft/Clari integrations; enrichment deliberately not built (Engage 00, F26.5).  
  Gong evidence: 1574_solutions__sales.png, 1012_platform__revenue-graph.png, 678_conversation-intelligence.png · EloState code: —
- **C-PLAT-39** [LOW] DocuSign integration (contract engagement signal) — MISSING. Missing: No DocuSign/contract signal.  
  Gong evidence: 1158_press__new-gong-and-workato-integration-makes-sales-data-more-visible-and-actionable-across-the-enterprise.png, 1141_press__gong-unveils-centralized-platform-for-revenue-teams.png, 1159_press__new-gong-and-workato-integration-makes-sales-data-more-visible-and-actionable-across-the-enterprise-2.png · EloState code: —
- **C-PLAT-41** [LOW] Jira context in Gong Assistant — MISSING. Missing: No Jira integration.  
  Gong evidence: 1005_platform__foundation.png · EloState code: —
- **C-PLAT-43** [LOW] LMS / CMS / coaching platform integrations — MISSING. Missing: No LMS/CMS integrations; call embeds exist but are switched off (D11), training lives in Remote Sales -> Training.  
  Gong evidence: 1571_solutions__revenue-enablement.png, 505_blog__sales-performance-management-software.png, 224_blog__gong-for-onboarding.png · EloState code: src/app/embed/call, src/app/dashboard/remote-sales/training
- **C-PLAT-44** [LOW] Customer success / support system integrations — MISSING. Missing: No Gainsight/support-system integration (the C.A.R.E extension reads Zendesk/Intercom/Front threads for coaching only).  
  Gong evidence: 680_customer-retention-management-software.png, 752_customers__case-studies__how-greenhouse-sows-the-seeds-of-success-with-ai-backed-revenue-intelligence.png, 442_blog__sales-ai-tools.png · EloState code: —
- **C-PLAT-45** [LOW] Other named integrations (Loom, Power BI, SharePoint, etc.) — MISSING. Missing: No Loom/Power BI/SharePoint integrations; BI only via the public API.  
  Gong evidence: 992_partnerships__microsoft.png, 681_customer-success-software.png, 1139_press__gong-teams-up-with-zoom-to-deliver-revenue-intelligence-for-zoom-meetings.png · EloState code: —
- **C-PLAT-46** [LOW] Crossbeam integration (partner data in Engage and briefs) — MISSING. Missing: No Crossbeam/partner-data integration; MCP client in agents not built (F32.5 open).  
  Gong evidence: 215_blog__gong-collective-integrations-july-2026.png, 179_blog__ecosystem-led-growth-gong-crossbeam.png · EloState code: —
- **C-PLAT-56** [LOW] MCP client / MCP Gateway (inbound partner data, e.g. HubSpot MCP) — MISSING. Missing: No MCP client / gateway to pull partner data into agents or the assistant.  
  Gong evidence: 1012_platform__revenue-graph.png, 1007_platform__mission-andromeda.png, 1015_platform__trust.png · EloState code: —
- **C-PLAT-58** [LOW] Gong Insights powered by Snowflake (data share, BI reports) — MISSING. Missing: No Snowflake data share or BI connector.  
  Gong evidence: 1122_press__gong-partners-with-snowflake-to-help-customers-optimize-revenue-performance.png, 1049_press__gong-brings-insights-to-business-intelligence-tools-for-more-informed-decision-making.png, 1132_press__gong-recognizes-revenue-intelligence-pioneers-with-2020-golden-gong-awards.png · EloState code: —
- **C-SEC-03** [LOW] ISO/IEC 42001 AI management — MISSING. Missing: No ISO 42001 attestation or certification.  
  Gong evidence: 1015_platform__trust.png, 419_blog__responsible-ai-approach-at-gong.png · EloState code: src/app/privacy/page.tsx
- **C-SEC-04** [LOW] PCI DSS — MISSING. Missing: No PCI DSS scope; card numbers are removed from new transcripts (9+ digit redaction, D15) but not from audio.  
  Gong evidence: 1015_platform__trust.png, 1570_solutions__manufacturing.png, 993_payments-and-financial-infrastructure.png · EloState code: src/lib/coach/remote/redact.ts
- **C-SEC-06** [LOW] CSA STAR — MISSING. Missing: No CSA STAR attestation or certification.  
  Gong evidence: 1015_platform__trust.png, 1575_solutions__tech.png, 318_blog__how-were-prioritizing-customer-security-with-new-data-protections.png · EloState code: src/app/privacy/page.tsx
- **C-SEC-08** [LOW] EU-U.S. Data Privacy Framework / Privacy Shield — MISSING. Missing: No EU-U.S. DPF attestation or certification.  
  Gong evidence: 975_legal__privacy-policy.png, 1015_platform__trust.png, 1069_press__gong-io-announces-soc2-type-ii-and-eu-privacy-shield-compliance.png · EloState code: src/app/privacy/page.tsx
- **C-SEC-11** [LOW] Bring Your Own Keys — MISSING. Missing: No customer-managed keys.  
  Gong evidence: 1015_platform__trust.png, 442_blog__sales-ai-tools.png, 547_blog__security-best-practices-for-the-gong-revenue-ai-os.png · EloState code: —
- **C-SEC-23** [LOW] Security program and leadership (CISO, Chief Trust Officer) — MISSING. Missing: No named security programme or CISO.  
  Gong evidence: 004_about.png, 1059_press__gong-hires-chief-information-security-officer-amidst-massive-growth.png, 1170_press__unlocking-the-trust-barrier-new-gong-research.png · EloState code: —
- **C-SEC-30** [LOW] Data residency / processing locations (USA, Europe, Israel) — MISSING. Missing: No choice of data region; single Supabase project.  
  Gong evidence: 975_legal__privacy-policy.png, 073_blog__ai-prompt-templates-financial-services-sales-teams.png · EloState code: —

## Closed since this audit (appended 2026-12-12; the status rows above are the audit as taken)

Each item below was built, checked (`npm run check`, exit 0) and deployed after the audit. [OBSERVED] from the commits; the rows above are left as they were, so the audit can be compared against later ones.

| Item | Was | Now | Commit |
|---|---|---|---|
| C-DEAL-10 deal board forecast category · C-FCST-16 pipeline coverage | PARTIAL · MISSING | BUILT | 19586d7ea |
| C-DEAL-21 competitor and close-before-next-call warnings | PARTIAL | BUILT (champion left, no reply after proposal, missing contract still need data that isn't captured) | 13ab82d5d |
| C-FCST-19 at-risk deals closing this quarter on the forecast board | PARTIAL | BUILT | 9d6a557d4 |
| C-DEAL-45 · C-DASH-10 win/loss on the Forecast tab | PARTIAL | BUILT | 2d8ef4814 |
| C-FCST-06 company-named forecast categories | PARTIAL | BUILT | 99f2c6d1a |
| C-FCST-05 roll-up by region and product line (0463) | PARTIAL | BUILT | e7b55c78e |
| C-DEAL-09 · C-ACCT-18 notes on deals and contacts (0464) | MISSING | BUILT | f7c0ad5a5 |
| C-ACCT-13 contact page | PARTIAL | BUILT | c13060c00 |
| C-DEAL-03 deal board sort | PARTIAL | BUILT | 6f769dfd2 |
| C-ENG-23 do-not-contact flag on the contact (0465) | PARTIAL | BUILT | 1ef6ca23e |
| C-ENG-18 email templates and snippets with merge fields (0466) | PARTIAL | BUILT | 74bb16915 |
| C-ENG-17 call brief and next steps beside the step email | PARTIAL | BUILT (Gong's "Inspiration" not built) | 536ba1d77 |
| C-ENG-09 suggested to-dos that expire (rule-based) | PARTIAL | BUILT | 4995755b5 |
| C-CI-27 quick-start questions on a call's Ask (a collapsed prompt library already existed; the audit row overstated the gap) | PARTIAL | BUILT | b004d2e5e |
| C-AI-34 Ask across the Accounts list | PARTIAL | BUILT | 009f51b8a |
| C-AI-36 Ask about a contact (over their calls; email capture still external) | PARTIAL | PARTIAL (contacts done; emails need capture) | 478779360 |
| C-AI-28 Assistant tab: pipeline or accounts, Mine/Team, saved call questions (pipeline/account chats unsaved by the 2026-11-23 decision) | PARTIAL | BUILT | cfe827cea |
| C-DASH-05 pipeline created this quarter, per person and for the team, on the forecast board | PARTIAL | BUILT | 28769f8ca |
| C-CI-72 team average and top-quarter figures beside the rep's own on each call's stat strip (nobody named; hidden when the team is too small) | PARTIAL | BUILT | d410f24e9 |
| C-CI-28 threaded replies on call comments (0467) | PARTIAL | PARTIAL (replies done; comments on unscored calls still need a call-keyed path; a rep can't yet edit their own reply) | 3d4f3885f |
| C-CI-28 comments on calls with no score (0468) · a rep edits or removes their own reply | PARTIAL | BUILT | f134dd2b3 · 8f96a43eb |
| C-ACCT-06 account health: cited signals (sentiment, competitor, budget, timing, champion, engagement) and a stated rule → At risk / Watch / Healthy / Not enough to tell, on the account brief and the Accounts list (live model check on synthetic data: 5 of 5 signals cited, verdict per rule) | PARTIAL | BUILT | a8f1f93ed · 80314b042 |
| C-AI-02 contact briefs, written fresh on the contact page and never stored (founder picker 2026-12-12) | PARTIAL | PARTIAL (contact briefs done; briefs still read only calls, no web or CRM source) | 58d5fea99 |
| C-AI-18 agent conditions: a minimum deal amount and/or only some reps' deals, on any trigger; checked before the once-only claim; a test run says which one a deal missed (0469; founder picker 2026-12-12 "Agent depth") | PARTIAL | PARTIAL (conditions done; no visual canvas, no condition groups, no natural-language creation) | caf8c6217 |
| C-AI-19 agent triggers: a contact joins a deal (optionally one role) · a deal's amount or close date changes (0469) | PARTIAL | PARTIAL (contact and field triggers done from the deal panel; CRM-sync writes don't fire the field trigger yet) | caf8c6217 |
| C-AI-20 agent action: put the deal in a forecast category with a reason, as an event by the agent's owner (0469) | PARTIAL | PARTIAL (deal update done; Slack, email send and enrich still missing; webhooks wait on RSS_WEBHOOK_SIGNING_SECRET) | caf8c6217 |
| C-AI-09 AI fields: a company defines up to 10 typed fields (text, yes/no, number, date, one of a list); the AI answers them from each deal's calls, each answer citing its lines; the rep sets, validates or clears; Ask reads person-set values (0470; founder picker 2026-12-13; live model check on synthetic data: 4 of 6 cited answers, null where unsaid) | PARTIAL | PARTIAL (user-defined fields done; answers read only calls, no CRM write-back, no board column or filter by field yet) | 885ba4be4 |
| C-AI-09 AI fields on the Board: a column per field, a field + value filter kept in saved views (keys never carry a customer's words), and an agent action that fills the fields when a call is added (0471; founder picker 2026-12-13) | PARTIAL | PARTIAL (board, filter and agent fill done; answers read only calls; no CRM write-back) | 5554d7943 |
| C-ENG-04 agent trigger: a call on a deal ends with chosen outcomes (an Engage dial's or a recorded call's), once per dial or per call and outcome; hidden calls never fire; conditions apply (0472; founder picker 2026-12-13) | PARTIAL | PARTIAL (call-outcome trigger done; no email-engagement trigger, no tracking; follow-up email still sent by hand) | c4499b766 |
| C-ENAB-22 lesson quizzes: a course step can be a multiple-choice quiz with a pass mark; graded by the server against answers only managers can read; every try kept; a pass finishes the step; managers see best score and tries (0473; founder go-ahead 2026-12-13) | PARTIAL | PARTIAL (quizzes and assessments done; no AI course builder) | 848792c99 |
| C-ENAB-22 AI course builder: a manager drafts lessons and a quiz from their own pasted material; every item cites its paragraph (uncited ones dropped and counted); the draft opens in the editor and saves only through the manager's save (live model check on synthetic material: 5 cited lessons, 5 questions with right answers) | PARTIAL | BUILT (courses, quizzes and AI-built courses; source is the manager's material, never calls) | 9725bd1fa |
| C-SEC-15 custom redaction: a company admin lists up to 100 words and phrases removed (whole words, any case) from every transcript line and note stored from then on; terms are text, never patterns; applied again after corrections; the list is admin-only, a rep sees the count (0474) | PARTIAL | PARTIAL (custom terms done; no audio redaction; names and conditions not caught by rules) | d1251f20f |
| C-AI-18 natural-language agent creation: a manager describes an agent in plain words; the model gets trackers, usable flows and active reps as numbered names (never ids), and its proposal must pass the saved agent's own trigger and action rules (unknown items never guessed; invalid steps dropped and counted); it opens in the editor and saves only through Save (live model check on synthetic lists: 3 of 3 right) | PARTIAL | PARTIAL (conditions and natural-language creation done; no visual canvas, no condition groups) | bd63d39db |
| C-SEC-07 a copy of one customer's data: a company admin finds them as for an erasure, unticks anything that is someone else, and downloads a JSON file of the ticked calls' current transcripts (speakers named), notes, latest AI summary and brief, and the ticked prospect, contact and account records; the file lists what it leaves out; the server re-runs the erasure search and refuses other ids; audited by masked hint and counts | PARTIAL | PARTIAL (erasure and a copy of a person's data done; no compliance statement, which is for counsel) | 97ffe97a6 |
| C-DEAL-14 tracker column on the deal board: the trackers heard on each deal's calls (current transcripts, only calls the reader may open) as a column, three names then +N, and a Tracker heard filter saved by tracker id | MISSING | BUILT (no CRM sync of tracker stats: EloState is the record, R2) | 68c2f5033 |
| C-ENG-42 rephrase / tone on the email: Shorter, Friendlier, More formal, More direct, Fix spelling and grammar on a due Engage email; the rewrite replaces the text on screen with one undo; a rewrite adding a number the rep didn't write is refused (live check: 5 of 5 tones kept every number) | MISSING | BUILT | 1993809b1 |
| C-AI-39 Ask about a contact: found already built on audit 2026-12-13 — the contact page has an Ask over the calls that person was on (478779360) and a brief on them from their calls, written fresh and never saved (58d5fea99) | MISSING | BUILT (the catalogue row predated both) | 478779360 · 58d5fea99 |
| C-AI-41 Ask on the home page: an Ask box on Today and the Calls home opens the Assistant with the question asked once across your own pipeline | MISSING | BUILT | 85266fe87 |
| C-DEAL-06 activity dot timeline on the deal board: eight weekly dots per deal (calls the reader may open, logged emails, messages and meetings), sized by volume, said in words | MISSING | BUILT | a09b64990 |
| C-ENG-11 to-do prioritization: Engage due steps can be ordered most important first — replied in the last 7 days, then deal size, then days overdue — by rules stated on screen, each step showing its reasons (rules, not a model score) | MISSING | BUILT | f2f8c4e9e |
| C-ENG-53 Scripts (persona-based call scripts) | MISSING — no call-script library by persona | BUILT — call scripts with a persona in the Engage library (0475); a call step offers the ones for the contact's title first, filled for the person | 4db007813 |
| C-ENAB-39 sales readiness benchmarking: team call stats compare each rep with the top performers (the call page's one rule) or reps the manager picks — a benchmark row and each rep's signed difference per stat | MISSING | BUILT | 49810e9cf |
| C-DEAL-13 deal type tags: a deal is New business, Upsell or Renewal (a fixed list, 0476) — set on the deal panel, a Type column and filter on the board once a deal has one, kept in saved views, a forecast roll-up by deal type | MISSING | BUILT | f8860af99 |
| C-ACCT-09 expansion / upsell / cross-sell detection: the account brief cites openings to sell more (positive-only expansion signal, brief v2), and the accounts list shows a count and an Expansion openings filter | MISSING | BUILT | 0a74eb4bc |
| C-ACCT-07 churn risk detection and alerts: a customer (an account with a won deal) whose health reads At risk is flagged as Churn risk on the accounts list with a filter; a new brief that moves a customer into At risk alerts the reps on its deals in the bell (0477) | MISSING | BUILT | 9848ea164 |
| C-ENG-06 auto-stop flow on reply: an email or message received, logged through the API with the contact it came from (0478 contact_id), ends that contact's running flows on the deal as replied — the app's own rule; replies with no contact still show as a notice | PARTIAL | BUILT | 66f414a42 |
| C-ACCT-20 Renewals Closing This Quarter view with warnings: a ready-made board view of open renewal deals (0476 type) closing this quarter, each with the board's warnings | MISSING | BUILT | 728c9facc |
| C-ACCT-08 renewal alert with AI-drafted email: open renewal deals (0476 type) closing within 30 days alert their rep and split holders in the bell once per close date (0479, nightly); the deal drafts the renewal email from its calls through Ask Coach, for the rep to edit and send | MISSING | BUILT | 668ca6a10 |
| C-AI-05 brief time frame selection: deal and account briefs read a picked frame — newest calls, last 30, 90 or 180 days — and the deal brief steps follow the same frame | MISSING | BUILT | 57dd8fc84 |
| C-AI-04 brief preview: a manager tries an unsaved brief template on one of their recent calls and reads the answers with their lines before saving; nothing is stored | MISSING | BUILT | 4078ae757 |
| C-ENG-28 AI lead scoring: an open deal shows how likely it is to be won from this team own closed deals at the same warning level (0480 nightly record), with the evidence; nothing is shown until 10 closed deals and 5 at the level — no fixed weights | MISSING | BUILT | ead38d346 |
| C-ACCT-22 whitespace analysis: the account page shows each of the company product lines (from deals) as not yet offered, open, bought, or tried and lost on that account | MISSING | BUILT | aa5ab6809 |
| C-FCST-17 renewal / retention forecasting: the forecast board shows the quarter renewals (0476 type) — renewed, churned, still open and overdue — with retention so far and at most, by amount | MISSING | BUILT | d2aee769d |
| C-FCST-28 sandbagging / hero-commit detection: a person whose final Commit landed under 85% or over 115% of closed won in three or more of the last four quarters, and never the other way, is marked Commit runs low / high on the forecast board | MISSING | BUILT | 692a5b1b3 |
| C-ENAB-05 manager coaching insight callout: a one-line takeaway under each manager in the coaching table, from their feedback, listens and response time against the middle of at least three managers | MISSING | BUILT | 1d8011542 |
| C-CS-11 churn root-cause analysis: lost renewals read against the risks their account last brief cited before the churn, on the accounts list | MISSING | BUILT | 6089329cc |
| C-ENG-50 re-engaged contact alert ("is back"): a bell alert when a deal the nightly job saw gone quiet hears back by call or reply | MISSING | BUILT | 5c12ebdeb |
| C-DEAL-65 deal activity heat map (most active deals): a 4-week heat badge per deal, relative to the board, and a Most active sort | MISSING | BUILT | 62210287b |
| C-DEAL-77 tracker-gated stage progression checklist: a stage may require trackers heard on the deal calls; the database refuses a person moving a deal in before that; the deal shows the checklist | MISSING | BUILT | 07ef2f7c5 |
| C-CI-53 tracker optimize / performance review: managers mark recent hits right or wrong; each tracker shows its measured accuracy from 5 reviews | MISSING | BUILT | acc70022f |
| C-CI-56 customer-editable topic titles: a manager gives an AI topic label the company title, shown on every call with the AI label beside it, and can restore it | MISSING | BUILT | 0538d5807 |
| C-DEAL-26 missing-contract alert: deals record how far their contract got; from the first stage that needs one, an open deal with none is flagged on the deal and in its owners bell | MISSING | BUILT | 39e37b63e |
| C-DEAL-70 hidden detractor flagging: on request the coach reads a deal newest calls, checks the rep guess first, and names customer-side people who pushed back, with cited moments and whether they are on the contact list | MISSING | BUILT | b0c9dc398 |
| C-CI-110 conversation power dynamics: the call page says who led, from who asked more questions, spoke more and held the longest turn (two of three decide) | MISSING | BUILT | 25838ee3d |
| C-FCST-26 forecast heat map of the team | attainment numbers, past quarters only, unshaded | BUILT | c106ec08f |
| C-DASH-16 activity by account tier: calls, emails or messages and meetings over 90 days per account, by tier derived from deal value (thirds; no value is Tier 3) | MISSING | BUILT | feefda302 |
| C-AI-03 trackers attached to briefs: a brief template question can name a tracker and is answered with the lines where it was heard (no AI, read fresh each run) | MISSING | BUILT | a060b99d9 |
| C-AI-54 prompt library for accounts: Account growth and Prospecting prompts under the Ask across accounts, asking only what that box holds | MISSING | BUILT | 1fe3ba164 |
| C-ENG-21 best time to call: connect rate by day and time from the team's own logged call outcomes, recommended only from 5 calls | MISSING | BUILT (time; channel and message not built) | be02688f5 |
| C-FCST-21 forecast recommendation: a suggested forecast (closed won plus open deals at the team's own odds by warning level), beside the Commit, never filled in | MISSING | BUILT | de58cd669 |
| C-AI-59 accelerate pipeline agent: a new deal is added agent trigger (0486), once per agent and deal, with a Follow up a new lead template | MISSING | BUILT | cf190eb3a |
| C-DASH-17 create pipeline from a dashboard: Start a deal on accounts with no open deal opens the new-deal form with the company filled in | MISSING | BUILT | 827fe9206 |
| C-ENG-48 outreach snippets from historical wins: Emails that worked under each flow email step, the team's own emails ranked by deals won and replies after them (10+ sends) | MISSING | BUILT | 740ea88ed |
| C-DEAL-54 contact role-change reminder: a new title on a contact of an open deal tells its rep (0487) | MISSING | BUILT (from recorded changes; no enrichment) | 1fb359b5a |
| C-DEAL-27 champion left the company: a contact moving off the deal's account tells the rep, champion said first (0487) | MISSING | BUILT (from recorded changes; no enrichment) | 1fb359b5a |
| C-CI-81 Add a feature request from a transcript | no way to file one | BUILT | 5cf7b0942 |
| C-ENG-29 target accounts from buying signals: Ready for a deal filter and chip on Accounts, from signals on record | MISSING | BUILT (own record; no bought intent data) | 587f07404 |
| C-ENG-52 scheduling links in Engage: a rep booking link filled as {my_booking_link} (0489) | MISSING | BUILT (any scheduling tool by link; no vendor integration) | 5cd863924 |
| C-AI-27 Incremental agent updates | MISSING | BUILT (fields and playbook agents skip the AI when the same calls were already read against the same list; no duplicate playbook reads) | d140686e8 |
| C-AI-25 Agent files (documents as execution context) | MISSING | BUILT (an on-demand agent carries a reference document, pasted or loaded from a text file, read beside the calls) | 4c8154bfb |
| C-PLAT-17 Automatic activity mapping | PARTIAL | BUILT (a call suggests its deal from the client name or the deal's booked next call; the rep confirms, by design) | f0fd7d36a |
| C-ENG-02 Engage Flows (LinkedIn step) | PARTIAL | BUILT (manual LinkedIn message step: message, people search, mark sent; auto-sent email still needs a sending service) | 7a31adaaa |
| C-DEAL-29 Warning: no or incomplete action items | PARTIAL | BUILT (an open deal with no open to-do is named on the deal with its fix; a gap in the record, so the level is unchanged) | c00657cb8 |
| C-DEAL-32 Warning: close date in the past / before next call | PARTIAL | BUILT (close date before the next booked call was already raised by 0461; the gap file was stale) | 0461 |
| C-ENAB-14 Manager notified when AI Call Reviewer scores fall below a threshold | PARTIAL | BUILT (a session in the rubric lowest band, under 40, sends its managers one bell line to the call; the line is the rubric band, not a company setting) | bd92b3080 |
| C-CI-26 Key moments and buyer-question highlights | PARTIAL | BUILT (the customer questions are listed with their times beside the rep questions, each playable) | 0811fbe1b |
| C-CI-73 Rep stats trends over time (progress tracking) | PARTIAL | BUILT (each interaction stat week by week for the team or one rep, on Team call stats) | 27e84713c |
| C-CI-71 Stats export and filters (rep/team, date range, call type) | PARTIAL | BUILT (Team call stats download as CSV for the current period, team and category, with weeks) | 95099cffe |
| C-CI-100 Question and objection markers on the call timeline | PARTIAL | BUILT (the call page lists its objections, handled or not, each playable from its moment, beside the timed question lists) | 22ba33a27 |
| C-DEAL-24 Warning: negative sentiment / unaddressed objections | PARTIAL | BUILT (an objection not handled on a deal call in the last 30 days is a deal warning, from the tracker counted rows) | c78b1103f |
| C-ENG-10 To-dos by Accounts / Pipeline | PARTIAL | BUILT (by deal: a By deal order on Engage Today groups the due steps under each deal; by account not built, the steps do not carry it) | 1447f49b0 |
| C-CI-66 Topic duration vs top performers | PARTIAL | BUILT (topic coverage narrows to one rep, and each topic shows the top performers minutes over their own calls) | 975245703 |
| C-ENAB-31 Per-rep initiative adoption grid | PARTIAL | BUILT (adoption board By rep: every message by every person, each over their own calls) | 4c99233c3 |
| C-FCST-16 Pipeline coverage | MISSING | BUILT earlier (coverage per person and team under Open closing, and in the CSV; the gap list was stale) | 19586d7ea |
| C-FCST-18 Revenue Insights: gap to target, deals to hit target, deals at risk | PARTIAL | BUILT (Path to target under the forecast board: what is still needed and the deals closing this quarter that would cover it, Commit first, each with its warning) | f892fb164 |
| C-ENAB-32 Initiative tracker mentions linked to deals | PARTIAL | BUILT (adoption board By deal: the deals a message was said on and never said on, with amount, stage, close date and a link) | 7f0c21986 |
| C-DEAL-73 People timeline per deal | PARTIAL | BUILT (Contacts tab: a mark per deal call for each contact, on N of M calls and the last one) | 914dde81c |
| C-DEAL-75 Target attainment and pipeline coverage tiles on deal boards | PARTIAL | BUILT (a quarter line above the deal board: won of target, share, coverage; one scopeTarget rule with the forecast board) | 62471d5af |
| C-CI-14 CRM opportunity details on the call page | PARTIAL | BUILT (the call page deal line shows stage or outcome, amount and close date; no probability field exists) | 56c27b0bf |
| C-DEAL-55 Data-driven deal prioritization | PARTIAL | BUILT (deal board order Highest expected value: amount times the team own odds at the deal warning level) | 94c125455 |
| C-CI-40 Search and tracker filters by who said it | PARTIAL | BUILT (Search Said by: the rep or the customer, with words; does not contain a tracker not built) | 2d451ebfd |
| C-ENG-25 Engage Accounts / Contacts views | PARTIAL | BUILT (contacts list across accounts with account, deals, calls and last call; account score sort and enrol from account not built) | c6fb89d25 |
| C-CS-03 Top themes report (share of accounts) | PARTIAL | BUILT (each theme: came up on N of M calls with the share, and K of L accounts) | 72d9f0410 |
| C-DEAL-53 Share and assign tasks and notes on deals | PARTIAL | BUILT (assign: a deal to-do can go to a teammate and is tagged for them; shared deal notes not built) | 13fcfdd7c |
| C-CI-77 Activity stats (calls, emails, meetings per rep) | PARTIAL | BUILT (Team usage: emails and meetings per person from deal activity logs and Engage) | 6a1b5ccfa |
| C-ACCT-10 disengagement flag: a live account (open deal or customer) with 2+ two-way calls 30 to 120 days ago and no call or logged reply in the last 30 days is flagged Disengaging on the accounts list, with a filter saved tabs keep, and the flag reaches Ask across accounts | MISSING | BUILT | 45a32c691 |
| C-ACCT-17 activity timeline filters: by person (the calls a contact was linked to) and by date range, beside the kind and deal filters and the account call search | PARTIAL | BUILT | cd58ed04d |
| C-DEAL-60 champion health (champion quiet warning) | PARTIAL | BUILT (a quiet champion; identifying new champions from engagement still not built) | 137437465 |
| C-ENAB-17 role-play interaction stats (talk share, questions, longest turn) on the practice review | PARTIAL | BUILT (per-criterion rubric scoring of practice still not built) | eb19f45 |
| C-ENG-44 contact panel: the contact page shows their flows and the current step of each as the to-do, beside deals, timeline and notes | PARTIAL | BUILT | e5bb910 |
| C-DEAL-47 buying committee: roles covered, people engaged in 30 days, single-threaded warning on the deal's contacts | PARTIAL | BUILT (an account-wide org-chart map is still not built) | 00afde9 |
| C-CI-75 team recommendations: talk more or less about a tracker, from sale rates with and without it, with counts and a not-proof-of-cause note | PARTIAL | BUILT (AI-read topics not yet included; trackers only) | 9727c44 |
| C-ENAB-41 peer coaching: teammates comment on a library call they may play (approved clips for Online Sales), append-only, erased with the call | MISSING | BUILT (time-stamped comments on a moment of the call are not built) | cb07004 |
| C-ENAB-41 correction: the row above gave the original status as MISSING; gap-status.json records PARTIAL (comment route was managers only). Current status unchanged | PARTIAL | BUILT | cb07004 |
| C-CI-64 talking speed: words per minute on the call page (with own average and team norms), in Team call stats, its CSV and the public stats read | PARTIAL | BUILT (calls stored before 0502 show a dash) | 6bf6be8 |
| C-CI-52 track similar concept: each Theme Spotter theme says how many open deals it came up on, of the open deals behind the calls, before it is tracked | PARTIAL | BUILT | 17b974a |
| C-ACCT-21 shared account notes: a Notes card on the account page, read and written by whoever sees the account, reached by erasure like deal and contact notes | PARTIAL | BUILT | 73c5667 |
| C-CI-108 speaker-coded mentions: tracker hits marked on the call player timeline in the speaker lane colour, click to play | PARTIAL | BUILT | 6d7ad24 |
| C-FCST-22 key deals: the forecast lists the quarter's largest open deals with owner, category, close date and warning | PARTIAL | BUILT (a list under the board, not a separate tab) | 00e6fef |
| C-CI-87 calls page: Recordings shows booked calls through next week above recorded and in-progress calls | PARTIAL | BUILT (Macro Mode keeps its bare list) | 6a40d39 |
| C-DEAL-74 prescriptive actions: each deal warning adds its fix as a one-click to-do due tomorrow | PARTIAL | BUILT (no win-rate lift shown; none is measured) | 2846f71 |
| C-CI-90 words trend: on Search, the share of each week's calls a phrase was said on, by anyone, the rep or the customer, over 8 to 26 weeks | PARTIAL | BUILT | 6437d87 |
| C-FCST-14 pipeline value waterfall: start, added, won, lost, raised, lowered, end on the Forecast changes card | PARTIAL | BUILT (open pipeline for the chosen week; not quarter-scoped pushed-out/pulled-in) | c656f8e |
| C-CI-86 team call calendar: each booked and held call shows its deal stage, amount and forecast category; a call not yet ended is marked In progress | PARTIAL | BUILT (In progress = not ended, not a live-audio signal) | ce1b619 |
| C-DEAL-35 warning: no response after proposal sent — contract marked sent 7+ days ago with no call or logged reply since (0504) | PARTIAL | BUILT (measured from the contract Sent status; 7 days fixed, not yet a company setting) | 43c9316 |
| C-CI-16 call outline: each topic section carries up to three plain outline notes on what it covered, under its timestamped label | PARTIAL | BUILT (on request per call per the founder picker; splits stored earlier have no notes) | d619181 |
| C-FCST-15 weekly forecast-category breakdown: each week of open value split by the category deals held then, on the Forecast changes card | PARTIAL | BUILT (standard category names; company labels roll up to their base) | a62dfdf |
| C-FCST-23 forecast alerts: behind pace, pipeline still needed, renewals past close date, in one card on the forecast board | PARTIAL | BUILT (in-app on the board, rule-based; no push or email) | 88d51c1 |
| C-ACCT-14 account prioritization: Work first order on Accounts from stated points (churn risk, weak health with open deals, disengaging, ready for a deal, openings), reasons shown | PARTIAL | BUILT (accounts only; contacts not scored) | a8ba755 |
| C-ACCT-02 account segments: filters and saved tabs for renewal due in N days, churned (newest renewal lost, nothing open) and won value at least N | PARTIAL | BUILT (segments from the deals own type and amounts; no ARR field) | 05c1713 |
| C-CI-88 team activity feed: calls started, deal changes and flow steps, replies and meetings booked over 7 days on Today; managers switch to Team | PARTIAL | BUILT (emails counted as Engage steps done; no inbox sync) | 80c57a5 |
| C-DEAL-28 warning outcomes: beside the limits, each warning win rate on deals closed in the last year, with it vs without it (5-deal minimum) | PARTIAL | BUILT (shown to the manager; limits are not tuned automatically) | 3b3c4d9 |
| C-DEAL-76 weekly focus deals for sales leaders | PARTIAL | BUILT (the manager weekly routine names the open deals at risk, biggest first, with the total) | e75a29706 |
| C-FCST-12 scenario planning: Low (Commit only), High (plus Best case) and a typed what-if per category under the forecast board, for you and the team, nothing stored | PARTIAL | BUILT | 3cbe6f9a9 |
| C-DEAL-49 buying signals: the deal panel lists the positive signals (warming, next call booked, recent contact, pricing, senior contact, champion, contract) above the warnings | PARTIAL | BUILT (listed, no invented score) | d6e825ca2 |
| C-DEAL-58 anomaly vs similar historical deals: an open deal is marked slower than usual past the 75th percentile of days to win of 5+ won deals at half to double its amount | PARTIAL | BUILT (velocity, as a note; no discount anomaly, there is no discount field) | 2a2859afa |
| C-DASH-21 pipeline generation: the pipeline changes card shows pipeline created week by week, deals added and their value at each week end | PARTIAL | BUILT (a card, not a separate dashboard) | 0214adceb |
| C-ENAB-34 top-performer behavior analysis | PARTIAL | BUILT earlier (team call stats Compare with: top performers puts their averages under the team and each rep signed difference per talk stat; the gap list was stale; no behaviour beyond talk stats) | 49810e9cf |
| C-CI-85 hashtags that trigger actions: an agent can run when a manager comment visible to everyone on a deal call uses its #tag (0505), once per comment, e.g. #supportticket posts the company webhook | PARTIAL | BUILT (no built-in ticket system; the webhook carries it) | da216a57a |
| C-CS-06 product feedback / feature requests from conversations | PARTIAL | PARTIAL (a rep flags a customer line as a feature request and Market lists them grouped, built under C-CI-81; no automatic extraction) | 5cf7b0942 |
| C-AI-14 deal rescue: an open deal with a warning an email can answer shows Win it back, a re-engagement email drafted from its newest calls around its own warnings, nothing sent | PARTIAL | BUILT (drafted on request in the deal, not by the nightly agent) | 7e1d43003 |
| C-AI-16 Ask context filters: call search filters by the call deal status (open, won, lost), so Ask over the results reads only those calls | PARTIAL | BUILT (status, not stage names) | c13c30b5c |
| C-AI-35 Portfolio Ask with account filters: the Accounts Ask reads only the accounts the renewal due, won value and churned filters leave on screen | PARTIAL | BUILT (account filters; no industry segment in the model) | 416260a92 |
| C-AI-61 Copy AI answer: call, deal, account, search, library, contact, pipeline and accounts Ask answers have Copy, with citations as call times or names | PARTIAL | BUILT | 204be772f |
| C-AI-40 Ask Anything time window: deal and account Ask offer Calls from all time, 30 days, 90 days or 12 months | PARTIAL | BUILT (scope stays fixed by where you ask) | 204be772f |
| C-AI-51 Prompt library messaging and business cases: business case in the customer words (refuses to estimate) and three follow-up touches | PARTIAL | BUILT | 65e928bf8 |
| C-AI-52 Prompt library meetings and execution: mutual action plan prompt | PARTIAL | BUILT | 65e928bf8 |
| C-AI-56 Prompt library revenue operations: records to fix and close dates to move, in a Clean-up group | PARTIAL | BUILT | 65e928bf8 |
| C-AI-57 Prompt library customer and market intelligence: the customer words for the problem, and what customers keep raising | PARTIAL | BUILT | 65e928bf8 |
| C-AI-58 Prompt library custom prompt guidance: a writing-your-own line in our words | PARTIAL | BUILT (own guidance, not the CLEAR acronym) | 65e928bf8 |
| C-ENAB-19 AI Trainer difficulty levels: practice has Easy, Normal and Hard, a manager scenario level now reaches the prospect, and Try it harder steps up after a review | PARTIAL | BUILT | ead956000 |
| C-DASH-15 Account penetration: the Accounts list shows, for the accounts on screen, the share contacted in 90 days, with an open deal, with more than one contact, and customers | PARTIAL | BUILT (from the list; meetings are counted as contact) | 45043830d |
| C-AI-32 Assistant chat history and search: the Assistant page searches your saved questions by title and by any question or answer in them | PARTIAL | BUILT (your own saved call questions; pipeline and account asks stay unsaved by founder decision) | 4e0a6b2bf |
| C-AI-47 Pre-meeting email: a deal with a call booked today or later drafts a note that confirms the time and proposes an agenda from its calls, nothing sent | PARTIAL | BUILT (drafted on request; the invite stays the calendar file) | ac3ccebac |
| C-ENAB-25 Certifications: a rep is certified on a scenario by the first attempt the server recorded as passed, shown to the rep and per rep to the manager | PARTIAL | BUILT (derived from passed attempts; no badge artwork) | 06d9976e6 |
| C-ACCT-18 Contact notes: a contact page has shared notes (SubjectNotes, subject contact), and a customer erasure blanks a note that names them | MISSING | BUILT earlier (0464) | f7c0ad5a5 |
| C-DEAL-57 Alerts combining conversation and CRM events: any agent trigger can be limited to deals at chosen stages (migration 0506) | PARTIAL | BUILT (stage condition; no email events) | fe74e984d |
| C-AI-29 Add context to an Assistant prompt: any Ask box takes your own notes (typed, pasted or a text file, up to 8000 characters) for the question, cited as your notes, not saved | PARTIAL | BUILT (notes and text files; no binary files) | a8d3f05d0 |
| C-ENG-47 Engage seller workspace with built-in AI Assistant: each step card asks Ask Coach about its deal (calls, record, notes, team agents) without leaving Engage | PARTIAL | BUILT (per-deal Ask in each step) | 49034d630 |
| C-ENAB-44 Automated coaching task creation: the Training screen suggests, per rep, the scenario for the rubric item they miss most and assigns it with one click | PARTIAL | BUILT (suggested; the manager assigns, per §3.3) | a3f7be1d5 |
| C-AI-24 Custom agents from a prompt: an on-demand agent instruction runs by itself on any agent trigger and keeps its answer as a deal note (migration 0507); plain-word agent drafting was built earlier (C-AI-18) | PARTIAL | BUILT (on_demand action) | abcb08c28 |
| C-AI-26 Agent permissions and human approval of agent output: an agent can wait for its owner to approve each run (it says what it would do; approve runs it, decline does nothing; migration 0508) | PARTIAL | BUILT (approve or decline; no refine) | ccd72474e |
| C-ENAB-40 Coaching plans: a manager sets one rep a goal, optionally one rubric item, and a due day; the rep is told and sees it on Training; with an item, the plan shows how often the rep missed it on scored calls before and since (migrations 0509, 0510) | PARTIAL | BUILT (per-rep plan with measured progress) | e224ce2ed |
| C-ENAB-47 Coaching impact measurement: the Coaching tab shows win rate on each rep and the team deals closed in months they were coached (a plan open or a pattern marked coached) against months they were not, a rate from 5 deals a side, captioned as not proof of cause | PARTIAL | BUILT (win rate; ramp and quota not measured) | e7bcd8b1a |
| C-ENAB-38 Enablement analytics / training ROI: the Training page shows per practice scenario the reps who completed it and the win rate on their deals before vs after, each rep against their own earlier deals, captioned as not proof of cause | PARTIAL | BUILT (practice; courses not yet) | 134c94bdd |
| C-AI-30 Assistant creates assets from chat: a flow can be drafted from a plain description in the Engage flow editor, every step checked by the flows route rules, saved only by the person | PARTIAL | BUILT (flows from a description; no scorecards, no mode switch) | 808cb68b4 |
| C-ENAB-50 Success playbooks per motion: a company sets a deal playbook per deal type (new business, upsell, renewal); a deal reads its own type playbook else the default, decided once in playbookSet (§2.2) | PARTIAL | BUILT (playbook per deal type; clearing a type back to the default not yet) | 608bc140b |
| C-AI-22 Reusable agent skills — record correction: the company prompts in the Ask box are the on-demand agents (PromptLibrary reads /on-demand-agents), and any agent trigger runs one through the on_demand action (C-AI-24), so a company prompt is already a skill agents reuse; still open: tools or MCP inside a skill (F32.5, founder decision) | PARTIAL | BUILT (reuse by agents; tools in a skill not yet) | abcb08c28 |
| C-CS-08 Customer success uses — record correction: post-sale health and churn alerts (C-ACCT-07), renewal views and alerts (C-ACCT-20, C-ACCT-08), renewal forecast (C-FCST-17), churn root cause (C-CS-11) and a renewal playbook per deal type (C-ENAB-50) are built; still open: onboarding tracking | PARTIAL | PARTIAL (only onboarding tracking open) | 608bc140b |
| C-ENAB-15 AI Trainer voice role-play (also the voice half of C-ENAB-01, C-ENAB-48 and C-ENAB-21): reps speak their lines and the prospect answers in a voice, on the ElevenLabs services already in use; a company admin sets monthly minutes (0538, off until set; founder picker D9 2026-12-15 "Build, capped"); each voice turn is metered in ai_usage and the limit is counted from it; a spoken line is an ordinary turn, so review and scoring are unchanged (rubric scoring of practice stays open under D9) | PARTIAL | BUILT (voice; D9 rubric half open) | this commit |
| C-ENAB-50 follow-up: a deal type set back to the company default (POST key default with the type, 0512; a new row, never a delete) — record correction, audit 2026-12-16 | PARTIAL | BUILT (per-type playbooks can be set and cleared) | d99889372 |
| C-CS-08 Customer success onboarding tracking: each won customer gets the company onboarding checklist (default Kickoff call, Set up, First value, Live; managers set 1 to 12 steps), ticked per account as steps happen; the accounts list shows progress n/total and In onboarding / Onboarding stalled filters (no step done in 14 days, counted from the win when none is done); append-only tables, migration 0541 applied to production 2026-12-16 (founder picker "Build and apply") | PARTIAL | BUILT | this commit |
| C-CI-40 follow-up: search finds calls that do not mention a tracker (Tracker plus Said: Doesn't mention), counted only on calls since the tracker was added that have a transcript; off, draft and stage-limited trackers are refused in words | PARTIAL | BUILT | 4ed410429 |
| C-ENG-10 follow-up: Engage Today lists the due steps by account (a By account order; deals with no account last, linking to the account page) | PARTIAL | BUILT | b8075c770 |
| C-ENAB-41 follow-up: a Library comment can be pinned to the moment playing and plays the call from there (0548, applied to production 2026-12-18, founder picker) | PARTIAL | BUILT | 975a67fa3 |
| C-ENAB-17 follow-up: a practice of an assigned scenario is graded item by item on the rubric items the scenario trains (d1876a58b); a manager test run is graded the same way (32d5eb982); each attempt keeps the grade per item, never the quoted words, and the manager sees the latest under its score (0549, applied to production 2026-12-18, founder picker; 94107e9a6) | PARTIAL | BUILT | 94107e9a6 |
| C-AI-19 follow-up: the "a deal field changes" agent trigger also watches the company's own deal fields (0470) by id, fired by a person's write or clear that changes the value, never by the AI's fill (0550). Record correction: no CRM sync writes a deal's amount or close date (send-to-crm is outbound only), so every such write already fires the trigger | PARTIAL | BUILT | this commit |
| C-DEAL-53 still open: shared notes on a deal (a note thread on the deal itself) are not built; per-playbook-item notes (0373) and assigned to-dos are | PARTIAL | PARTIAL | — |
| C-DEAL-53 correction: the row above (39e8794e6) said shared deal notes are not built. They are: subject_notes (0464, C-DEAL-09, f7c0ad5a5) are notes on the deal that anyone who can see the deal reads and writes, in the deal panel Notes tab (RemotePipeline.tsx); with assigned to-dos (13fcfdd7c) both halves of share and assign tasks and notes are built | PARTIAL | BUILT | f7c0ad5a5, 13fcfdd7c |
| C-AI-18 condition groups: an agent's conditions (minimum amount, reps, stages) can be set to hold all together, as before, or any one of them (0552: "when"."match" all or any, checked by rss_valid_agent_when, false never null); a deal that meets none is passed over with every miss named. The visual workflow canvas is still not built | PARTIAL | PARTIAL | — |
| C-ENG-05 per-template stats: a done email step keeps the template it was written from (0553, engage_activities.template_id, refused on any other action); Engage Analytics lists each template with emails sent, people, people who replied after it and the reply rate (a reply credits the last email before it). Opens, clicks and bounces stay out: EloState does not send the email (Engage E1) | PARTIAL | BUILT (opens and clicks decided against, E1) | — |
| C-CI-98 historical import: Recordings (Coaching mode) has Import past recordings, folded closed: up to 20 audio or video files at a time, one call per file, titled from the file name and dated from the file when within the 90 days the server accepts. Each runs the single upload's steps in turn (create, consent line, signed upload, finalize) saved without transcribing, then the call is ended; the hourly transcript recovery reads it, or the rep reads it on the call page. The API upload with a real key is still untried (OPEN.md) | PARTIAL | BUILT | this commit |
| C-DASH-06 executive and board reporting: under the Forecast board, Quarter in review (folded) sets the quarter, so far or closed, beside the one before and the same quarter a year ago (closed won and deals won from the board's own metrics, deals lost, win rate from 5 closed deals, average won deal, median sales cycle, pipeline created), each change in words, headed with the board's target, Commit and Best case; Print for leadership prints that section alone | PARTIAL | BUILT | this commit |
| C-DEAL-30 record: a red flag in a prospect email cannot be read, because a logged email keeps only its kind, time and a hash (0438), never its text, and email capture is not built (Revenue 00 R7). Call red flags stay with tracker_heard agents. Nothing to build until email capture is decided | PARTIAL | PARTIAL (email part waits on R7) | — |
| C-CS-06 feature requests from conversations: Market's Feature requests from calls has Possible requests not flagged yet (folded): customer lines from the newest 300 sales calls the reader can open that use a phrasing of asking (a wish, whether it can, plans, a need; one category vocabulary, requestPhrases.ts), not yet flagged, each with its words and moment, filed by a person in their own words through the existing route. Found by phrasing, not AI; nothing is filed automatically | PARTIAL | BUILT | this commit |
| C-AI-15 sales content from conversations: the Ask over a set of calls (search, library folder, deal, account, contact) has a prompt library that builds enablement material from those calls: an objection-handling guide, a talk track from what worked, a discovery question bank, a customer FAQ, competitor responses, what the strongest calls do, themes and open promises; each asks for quotes and to leave gaps rather than fill them, and Save as document keeps and revises the result | PARTIAL | PARTIAL (enablement content done; scorecards are the founder rubric, not generated) | this commit |
| C-SEC-26 data export including recorded calls: Protection has Export the company's calls (folded), for company admins: every phone and video call in one ZIP, built in the browser from pages of 10 calls: calls.csv (when, channel, rep, client, outcome, linked deal id, where its transcript and recording are), one transcript file per call (the single-call download's format, trimmed lines out), recordings.csv with a link per recording that works for 24 hours (audio is linked, not copied, so a large company never needs gigabytes in a browser), and a README with the counts. Calls hidden from the admin are not read; a recording with an active trim gets no link, as the single-call download refuses it; any failed page stops the export and nothing is downloaded; each page is audited (counts only). 2026-12-20: the same ZIP also holds deals.csv, accounts.csv, contacts.csv and deal_contacts.csv, read 1000 rows a page from the current-state views, company-pinned; a rate-limited page waits and is asked for again | PARTIAL | BUILT | this commit |
| C-CS-05 Economic Pulse: the ready-made trackers have Economic pressure, switched on in one click by a manager: customer lines only (the economy, recession, inflation, interest rates, budget cuts, a tight budget, layoffs, a spending or hiring freeze, rising prices; whole words, one vocabulary in trackerPack.ts). Being an ordinary tracker, its share of calls, weekly trend, win rate with and without it and call search come from the tracker screens already built, and an agent can be set to notify when it is heard. No alert is sent until a manager sets one up | PARTIAL | BUILT | this commit |
| C-ENAB-21 dry run persona: practising a deal's next call has Rehearse with, when the deal has two or more people: everyone on the call, or one of them alone, each by role and job title, never by name (built on the server from the same replaced words as before); the choice is the persona the roleplay plays. Voice practice already applies to it (C-ENAB-15) | PARTIAL | PARTIAL (persona choice done; no choice of the prospect's voice) | this commit |
| C-ENAB-15 prospect's voice: when the company has voice practice on, the role-play setup has Prospect's voice: Company voice (as before, the default) or one of the five curated voices the Care voice setting already offers (curated-client.ts); the choice goes with each spoken reply and is kept with the persona in the in-progress copy; the speak route accepts only a curated voice id (anything else refused in words before any paid call) and makes the same one speech call, metered the same, so a chosen voice costs the same | PARTIAL | BUILT (voice and choice of voice; D9 rubric half open) | 2c4a446 |
| C-ENAB-21 prospect's voice: practising a deal's next call (Rehearse with) offers the same Prospect's voice choice, since it runs on the same role-play screen; the persona stays the deal's, by role and title | PARTIAL | BUILT | 2c4a446 |
| C-CI-04 uploaded video plays as video: the call page plays a recording whose stored content type is video/* (or, with no type known, a video-only name such as .mov) in a video player with controls, inline and metadata-only, driving the same play, skip, speed and talk-lane controls, so faces and shared slides are seen; audio files, a silenced copy with cuts (always mp3) and a file tagged video with no picture keep or fall back to audio. Live capture in EloState is still audio only (no camera or screen capture), and the Library, shared-call and embed players are still audio | MISSING | PARTIAL (uploaded video plays as video; no video or screen-share capture) | 2c4a446 |
| C-ENAB-43 collateral in outreach: the Engage Templates tab keeps collateral, a deck or one-pager saved as a name, an https link and a line on when to send it, personal or company (company ones by managers, as company templates); an email step in Today has Add collateral, which adds "name: link" to the end of the email for the rep to reword, carried by Open in email and Copy. Kept in the template library as a fourth kind (migration 0596, link_url; not yet applied); files are linked where the company keeps them, not uploaded into EloState, and opens of a link are not tracked | PARTIAL | BUILT (links in the library and in email steps; no file upload, no view tracking) | 2c4a446 |
| C-PLAT-03 Gong Revenue Harness: a company agent policy in Engage → Agents, set by a company admin. For each action an agent can take (brief, notify, to-do, webhook, playbook, AI fields, add to flow, forecast category, on-demand), the admin chooses Allowed, Waits for the owner's approval, or Not allowed. The table is append-only: each change is a new row, the newest one is the policy, and every change is written to the audit log. runAgent works out one verdict and every branch follows it (CLAUDE.md §2.2). A step that is not allowed never runs and is recorded as "Not done" with a plain sentence. If no action is allowed, the run records that it did not act. An approval kind sends the run down the existing approval path, and approving it runs only the allowed steps. If the policy can't be read, the agent does not act. Saving an agent whose every action is refused is refused in words, and a partial block or wait is reported when the agent is saved. Managers who are not admins see the policy read-only | PARTIAL | PARTIAL (company-wide limits per action kind and approvals done; no per-role or per-rep limits, no spend caps; 0597 not applied) | pending |
| C-AI-31 Deep Mode (deep research reports): a deal's Brief tab and the account page have a Research report. It reads up to 10 of the latest calls (2,400 lines) plus the record: stage, amount, close date, next call, changes, logged emails, messages and meetings, to-dos, playbook notes, AI fields and contacts. It has a summary, what the buyer said, risks, open questions and suggested next steps. Every point links to the call line it rests on or shows the record line. "What the buyer said" must rest on a call line, and a point with no real line is dropped. The report is saved on the deal or account once per basis (the calls, their transcript versions and the record). When the calls or the record change, it says the report may be out of date. It can be copied and printed on its own. Only someone who can open every call and deal it read can see it, and all erasure paths remove it. Writing a report is claimed before the paid run (once_claims "ai_run"), so a second press, a second tab or a reload never pays twice. If the answer is lost, the saved report is read back before the run is offered again | PARTIAL | PARTIAL (structured, cited report for one deal or account; not across the whole revenue dataset; 0598 not applied) | pending |
| C-AI-11 AI Deep Researcher: the same Research report as C-AI-31. It reads two sources, the calls and the deal or account record, into one structured report where every claim cites its call line or record line | PARTIAL | PARTIAL (two sources for one deal or account; not a research run across the whole revenue dataset) | pending |
