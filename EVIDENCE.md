# EVIDENCE.md — inspection of `docs/2ND MAIN PANEL DASKBOARD/`

Scope: the folder `docs/2ND MAIN PANEL DASKBOARD/` → one subfolder `home-screen-build/` → 10 markdown
files (00–09). No images, no raw/summary pairs (all `.md`). Every file opened in full, line by line.
Phase 0 per the Evidence Protocol (R1/R7): reading is gated; no code follows until approved.

| # | Path | Bytes | Opened | Proof — a fact from inside (not guessable from the name) |
|---|------|-------|--------|-----------------------------------------------------------|
| 00 | home-screen-build/00-READ-FIRST.md | 3360 | YES | [OBSERVED] Design-system table gives `yellow-400 = #FACC15`, `zinc-800 = #27272A`. The "Afternoon, Marcus" greeting is declared an **invented placeholder** "It has no basis in the sketch" (line 48). Out-of-scope list = 9 items incl. "Remembering which page the rep was last on". |
| 01 | home-screen-build/01-inspect.md | 2234 | YES | [OBSERVED] Heading 5 orders **reuse** of the Progress screen's tick-dial — "Do not write a second dial component" (l.53). Output = `INSPECTION.md` at repo root; unfindable items must be written "not found", not guessed (l.58-59). |
| 02 | home-screen-build/02-decisions.md | 4441 | YES | [OBSERVED] Title = "**Eight questions**" (l.3), Q1–Q8. Q1 option B worked example: "$400 today → 2.2 sales → 88 doors" (l.21). Q6 = "what counts as a restart" (cold launch vs background threshold). |
| 03 | home-screen-build/03-number-logic.md | 5112 | YES | [OBSERVED] Worked example yields `doors_needed = 79.2 → 80` (l.61). Introduces a **second ratio** `contact_ratio = 1/4.4` NOT named in the sketch (l.66-73). "To goal" shows zero as the words "goal met", never `$0` (l.136-138). |
| 04 | home-screen-build/04-data-model.md | 2497 | YES | [OBSERVED] Proposes `activity_events(id, rep_id, kind 'door'\|'presentation', occurred_at, local_date)` (l.32-38); **sales stay in the deals table**, not this log. "Store `local_date` explicitly" written once at insert (l.44-46). |
| 05 | home-screen-build/05-target-engine.md | 1999 | YES | [OBSERVED] `calculateDayTarget(input)→output` must have **no database calls inside** (l.16). "Zero sales is the one to get right" — `sales÷presentations = 0` makes `sales_needed ÷ 0` infinite (l.43-45). Floor/ceiling on the door number = a product decision to write down, not bury (l.47-49). |
| 06 | home-screen-build/06-home-pager.md | 2778 | YES | [OBSERVED] "**Do not persist the page index. No AsyncStorage, no database column**" — the reset-on-launch IS the absence of persistence (l.19-26). The single most-likely bug named: a horizontal drag starting on a dial must swipe, not tap (l.50-52). |
| 07 | home-screen-build/07-door-screen.md | 2896 | YES | [OBSERVED] Down-screen order (l.14-20): header → target card → 3 dials → earned → page dots → nothing. Tab bar's 4 items named: **Home, Pitch Performance, Today's Metrics, Role Play** (l.11). Ring ≈ 110pt at three-across; check "120 of 80" still reads (l.42-44). Four required states incl. "Goal met" (l.60-67). |
| 08 | home-screen-build/08-logging.md | 1526 | YES | [OBSERVED] Sold dial "almost certainly cannot be a bare tap" → opens the **existing deal flow**, "Do not write a second way to create a sale" (l.5-11). "No offline queue" (l.23). ⚠️ Its H1 reads "**Phase 07 — Logging a tap**" (mislabeled; see flags). |
| 09 | home-screen-build/09-verification.md | 2633 | YES | [OBSERVED] Day-boundary test seeds events at **11:50pm and 12:10am** in the rep's timezone, then repeats with tz ≠ server (l.17-20). Ends by requiring a single list of "**every decision made without John**" (l.64). ⚠️ Its H1 reads "**Phase 08 — Verification**" (mislabeled; see flags). |

## Flags — mismatches found inside (R3: the mismatch is often the most valuable finding)

- **F1 — Phase numbers in the file H1s drift off-by-one from file 08 onward.** `08-logging.md`'s heading is
  "Phase 07"; `09-verification.md`'s heading is "Phase 08". Filenames and the 00-READ-FIRST index are
  correct; the in-file titles are not. [OBSERVED]
- **F2 — The count of open decisions is inconsistent across the spec.** `00-READ-FIRST.md` calls Phase 02
  "**four decisions**" (l.12) in prose and "**Five open questions**" (l.19) in its index table — inconsistent
  even with itself — while `04-data-model.md` waits on "the **five answers**" (l.4). But `02-decisions.md`
  actually contains **eight** (Q1–Q8, its own title says "Eight questions"). The spec was expanded 5→8 and the
  cross-references were not updated. [OBSERVED]
- **F3 — The spec depends on a codebase this pack has not seen.** `01-inspect.md` l.6: "I have not seen this
  codebase." Phases 04–08 are explicitly *blocked* on Phase 01's findings AND on John's Phase-02 answers.
  [OBSERVED]

## What this spec is (one paragraph)
A phased build plan (not code) for a **rep home screen**: three funnel dials (doors → presentations → sold),
each `done / target`, with an **AI-calculated** door target worked back from a goal through a close ratio and
a contact ratio, plus a "dollars earned today" box — wrapped as **page 0** of a two-page horizontal pager whose
page 1 is the existing home screen, resetting to page 0 on every launch by *not persisting* the index. Design
tokens are Tailwind zinc + `yellow-400`. It is written for a React Native / Expo app and repeatedly says
**reuse** existing components (the Progress dial, the deal-creation flow, the sessions/deals tables) rather than
duplicate them.

## Not opened
- none — all 10 files in `docs/2ND MAIN PANEL DASKBOARD/home-screen-build/` were opened in full.

## Gate (R7)
This is Phase 0. `02-decisions.md` is itself a hard STOP: **eight decisions only John can make** (Q1–Q8), and
Phases 04–08 cannot be specified until those answers plus the Phase-01 codebase inspection exist. No migration,
component, or code is written until that is done and approved.

---

# EVIDENCE — "General Sales Interface for Elostate.pdf" (founder, 2026-11-24)

Phase 0 per the Evidence Protocol. Source: `/Users/elostate/Downloads/General Sales Interface for Elostate.pdf`, 1,286,648
bytes, 3 pages. Opened 2026-11-24 by rendering every page to an image (PDFKit, scratchpad/gsi/page1-3.png) and reading
each, plus the page text. This is the same document `docs/rss/MACRO-MODE-SPEC.md` names as its source (l.3, "3 pages,
shared by the founder 2026-11-22").

| Page | Opened | Proof — a fact from inside |
|---|---|---|
| 1 | YES (image + text) | [OBSERVED] A Gong call-page screenshot titled "RealityCorp Demo", "Jul 8, 2024 · 42m · Listened · Credax", tabs Highlights/Outline/Transcript/Call Info/Points of interest/Slides, player at "00:00 / 42:01" with three speaker lanes (Alex Castillo, Lorna Rice, Laurel Harmon). Text: "3 tabs — Highlights, Coaching, Next Meeting … Too many"; Highlights (cyan) = Call Brief, Key Points, Next Steps, then "generate follow up email/text/API integration (SalesForce/whatever platform the company uses)"; Coaching (green) = "scorechart 0-100, what they did well, what they need to improve upon. Harvard research on psychological effect on the wordings … (This is a way for us to boast about our system)". |
| 2 | YES (image + text) | [OBSERVED] Next Meeting (yellow) = "set the agenda, key points … Custom checklist upon finishing the call (must be reviewed) … integrated with calendar for reminders". "That's it. Nothing else. Super Simple." CRM: a Gong pipeline screenshot (cards "Open $5.58M (87)", "Commit $1.983M (13)", "Most Likely $683.5K (11)", "Best Case $1.31M (27)", "Closed Won $2.19M (36)"; rows BitForge, Sourcemax, WulfExtract, Indis, Exempla, ApexMind, Fundex, Exellix with Score/Warnings/Contacts/Activity/Next Call; overlay "pipeline inspection."). Top tabs wanted: "Open $figure, Closed Won, Closed Lost". |
| 3 | YES (image + text) | [OBSERVED] Per prospect: "To do (ex: send a follow up email), stage, next call date, last call date, potential/deal amount"; "oh I have to send Betty a follow up email on next steps". Video link "Using Gong Engage to Manage My Pipeline // How Gong Uses Gong". Manager flow: "Nothing will change here, except … see sales rep's pipeline/sales presentation". Braindump: "Hello Moses, what is our to do list for the day … 2 biggest needle mover … Open format summary of yesterday's performance." |

## Against the code (2026-11-24)

- Built (Macro Mode, 0303): the three call tabs (MacroCallView.tsx:41-44), follow-up email/text drafts, score +
  did-well + improve, agenda + checklist that must be reviewed + .ics reminders, pipeline tabs Open/Closed Won/Closed
  Lost with to-do, stage, next call, last call, amount, the manager's "Whose pipeline", and Today's brain dump with two
  needle movers and yesterday's numbers.
- Not built: "API integration (Salesforce/whatever platform)" — MacroCallView.tsx:293 says "Sending to Salesforce or
  HubSpot comes later; for now, copy it." [OBSERVED]
- Not shown: the Harvard-research basis of the coaching wording (MACRO-MODE-SPEC.md:25 records it; no screen cites it;
  no source is in the tree). [OBSERVED]
- At odds with "KEEP IT SIMPLE / nothing else": Macro Mode reduces a rep's TABS to Today, Pipeline, Calls
  (RemoteSalesShell.tsx:34-38), but features added 2026-11-23 live inside those screens and are not hidden in Macro
  Mode — on Pipeline: List/Calendar/Sources/Forecast views, the Ask box, risk and sentiment lines, stage practice, lead
  source, expected close; on Today: "Your coaching this week". [OBSERVED in code; whether each shows in Macro Mode is
  INFERRED from the absence of a macro check in RemotePipeline.tsx and RemoteToday.tsx]

Not opened: the video link on page 3 (a YouTube page; not fetched).

## Re-read 2026-11-25 — General Sales Interface PDF (founder: "the macro system did not follow the PDF")

- /Users/elostate/Downloads/General Sales Interface for Elostate.pdf · 1,286,648 bytes · 3 pages · opened as text (PDFKit) AND each page rendered to PNG and viewed.
- p1 image: Gong call page — "Ask anything about this call" box, tabs Highlights/Outline/Transcript/Call Info/Points of interest/Slides on the LEFT with "Call brief" + "Key points"; video tile, player (1.5x, 15s back/forward) and per-speaker talk lanes (Alex Castillo, Lorna Rice, Laurel Harmon) on the RIGHT. Text: "3 tabs … Highlights, Coaching, Next Meeting … Too many." Cyan highlight: Call Brief, Key Points, Next Steps, "then at the bottom generate follow up email/text/API integration". Green: "scorechart 0-100, what they did well … need to improve … Harvard research".
- p2: yellow highlight "set the agenda, key points … Custom checklist upon finishing the call (must be reviewed) … integrated with calendar"; "That's it. Nothing else. Super Simple."; image: Gong pipeline — top tiles "Open $5.58M (87)", Commit, Most Likely, Best Case, "Closed Won $2.19M (36)", Closed Lost; a TABLE with columns Name · Score · Warnings · Contacts · Activity · Next Call. Green: "top tabs —- Open $figure, Closed Won, Closed Lost".
- p3: cyan "tabs for each prospect —- To do, stage, next call date, last call date, potential/deal amount"; Manager flow "Nothing will change here, except … a section where managers can see sales rep's pipeline/sales presentation"; brain dump "when they first open the software … Hello Moses … 2 biggest needle mover … Open format summary of yesterday's performance."

Compared with the code [OBSERVED]:
1. Managers/admins in Macro Mode keep all 10 tabs + Today, the full pipeline and full Today (RemoteSalesShell.tsx:45, RemotePipeline.tsx:77, RemoteToday.tsx:40) — the PDF's simple screens only reach reps.
2. Macro call page (SessionDetailView.tsx:481) is one phone-width column: stage chips, consent status, a player with Download transcript/audio, Save clip, Trim and talk lanes, THEN the three tabs — not "3 tabs, nothing else", not the picture's tabs-left / player-right.
3. Opening Remote Sales lands on Calls (stats, start a call, list), not the brain dump "when they first open the software".
4. Pipeline prospects are stacked cards; the PDF's picture is a table with one column per field.
Present and matching: the three tabs and their sections in order; Send to CRM; scorechart 0–100 + did well / improve + cited research; agenda / bring up again / reviewed checklist with Add to calendar; Open $ / Closed Won / Closed Lost tiles; To do / stage / next / last call / amount per prospect; brain dump, needle movers, yesterday.

Not opened: the linked video "Using Gong Engage to Manage My Pipeline" (a YouTube link in the PDF).

# EVIDENCE — Gong capture `~/sitegrab-captures/GONG/gong.io-2026-11-22` (founder, 2026-11-25: "inspect the gong system images")

- **Path:** `/Users/elostate/sitegrab-captures/GONG/gong.io-2026-11-22/` · `desktop/` 760 PNGs (3.7 GB, 2880 px wide, up to
  ~15,600 px tall) · `pages.txt` 115,961 B (1,588 URLs; byte-identical to the `GONG 2` capture's) · `failures.json` (829 pages
  not captured: `net::ERR_INTERNET_DISCONNECTED`).
- **How it was read:** macOS Vision OCR of every page in 2,400 px tiles (scratchpad `gongocr/tools/ocr.swift`). **No image
  was viewed by eye** — the image reads were refused (four helper agents and two direct reads). Every fact below is [OCR]:
  words recognised from the screenshot, including inside product mock-ups; layout and drawn elements are unknown.
- **A fact from inside** [OCR]: `670_call-spotlight.png` (2880×10604) shows a call outline with the contents row
  "Introduction • Current Sales Process • Top Priorities • Challenges • Ideal Customer Profile • Visibility Into Deals •
  Identifying Successful Calls" and chips "OUTCOME" / "NEXT STEP" ("Rep to send meeting invite").
- **Three records, different fields** [OCR]: `009_actionable-sales-analytics` — a stat column "Talk Ratio … BEST PRACTICE …
  Team Avg 51%"; `008_account-management-software` — Coaching Inbox columns "Team Members · Coaching Activity · Recorded
  Calls · Feedback · Attended/Listened", row "Ben Duke · 180 Calls · 1 of 3"; `224_blog__gong-for-onboarding` — Team stats
  tabs "STATS · ACTIVITY · INTERACTION · TOPICS · TRACKERS · SCORECARDS · GONG USAGE · COACHING RECEIVED".
- **What it adds:** 217 of the 760 pages are not in `GONG 2` (122 blog posts, all 79 customer stories, 16 product pages incl.
  call-spotlight, complete-sales-coaching, conversation-intelligence, call-sharing). Per-image lines (760, one per PNG) and
  the facts mapped to ledger ids: scratchpad `gongocr/evidence_lines.txt`, `gongocr/FINDINGS.md`.
- **Used so far:** the question list on the call page (F9.6, 6fff9bad) answers the "questions asked" points of interest;
  saved-search follows (F12.7) match the "saved filter … alerting them" behaviour. Best-practice bands and topic advice per
  rep are recorded, not built (Gong benchmarks as targets are out of scope per the build plan's reference README).

## Not opened

All 760 PNGs by eye (read as files by OCR only), and all 197 product-page tiles cut for viewing. Blog/customer pages beyond
212, 022, 224, 076, 308, 383, 425 were OCR-ranked, not read.

# EVIDENCE — "Macro Mode ON edits.pdf" (founder, 2026-11-30: "review this PDF and apply all of the edits")

Phase 0 per the Evidence Protocol. Source: `/Users/elostate/Downloads/Macro Mode ON edits.pdf` · 1,616,165 bytes · 5
pages · opened 2026-11-30 with the Read tool, which returned each page's text AND its rendered image; every page and
every picture on it was viewed.

| Page | Opened | Proof — a fact from inside |
|---|---|---|
| 1 | YES (text + image) | [OBSERVED] Heading "This section is for Calls section", four numbered edits: (1) "Take this out, adds an extra step. Everyone should be able to access their calls so they can learn from it."; (2) "Lets add Transcript when it generates the feedback not during the call … simplified during the call"; (3) "Add a space on PROSPECTTOO"; (4) "make the Start Live Coaching button bigger … like 'HEY CLICK HERE TO START YOUR SESSION'". |
| 2 | YES (text + image) | [OBSERVED] Edit 5: "Having the recordings on here looks so messy … Separate tab called recordings. Calls section should only be for the action of calling." |
| 3 | YES (text + image) | [OBSERVED] "Love the work flow for micro mode TODAY: PIPELINE: CALLS / Brain dump first thing when they log in … works great"; "Add this Section at the bottom of 'YESTERDAY'". |
| 4 | YES (text + image) | [OBSERVED] "Add this below YESTERDAY. Label it Yesterday's Metrics. Instead of next 5 door focus, Replace it with Next Meeting's Focus. Then at the bottom Talk Listen Ratio out of 100, Rate Speech out of 100 etc. Then add the Start Knocking button." |
| 5 | YES (text only — no picture on the page) | [OBSERVED] "Pipeline section: Looks great, exactly what I wanted." "Fixes: on micro — Clicking on Today, Pipeline, Calls is slow, not instant. 1 second delay." "I still need to test it out with someone via zoom for feedback edits." |

## Images, one line each (R3) — 6 pictures across pages 1-4

1. p1 picture 1 — a dark card titled "Who else can open this call" (key icon), sub-text "Besides the rep and their managers. Give one teammate read-only access, with a reason. The rep and the teammate are told, and every open is logged."; a row "Johns Ramos · manager · by Moses Maniquiz  Take back"; a "Choose a teammate…" select, a "Reason (e.g. trair" field, a gold "Give access" button; status line "Access given. They and the rep have been told." [This is CallAccessGrants.tsx's panel.]
2. p1 picture 2 — the live-session screen's lower part: a collapsed row "Full transcript" (document icon, chevron) above a small outlined "End session" button.
3. p1 picture 3 — a ticked yellow checkbox with the text "Record and transcribe the **prospect**too. When you press Start, pick the call's tab (Meet, Zoom, Teams, your dialer) and tick **Share tab audio**." — "prospect" bold and run into "too" with no space.
4. p2 picture — Remote Sales, Macro Mode ON (tabs "Today · Pipeline · Calls", Calls selected; the Macro Mode toggle card on). "Start a call" with "Start a coaching session": an "Enroll your voice" banner, Online video / Phone toggle, the line "…To record and transcribe the **prospect**too, share the call's tab…" (the same missing space), "Client / campaign (required)", a wide gold "Start session" button, "+ Add details (where / how / what) — optional". Below, a "Calls" list (Gong · Nov 28 · in progress; New session · Sep 28 with stage chips Uploading/Transcribing/Analyzing·now/Scoring/Ready; New session · Aug 13; Test after feedback · Jul 15; "would like to learn how to sell expensive running shoes…" · Jul 8). The founder drew a blue line separating the start-a-call area from the calls list, enclosing the list.
5. p3 picture — Today in Macro Mode: banner "1 phone/video call is waiting to be scored … Review and score in Coaching"; "Hello Moses, what's our to-do list for the day?" with two needle movers ("Schedule meetings with Ryan, John K, Loren, and Chris." / "See how the workflow is with John R's new edit with Elostate online sales.") and a three-line list incl. "We need a profile when they log in to see metrics like Whoop."; "Change my plan"; "From your pipeline — send a follow up email to john · Bangladesh Airways"; a "Yesterday — No phone or video calls yesterday." card circled in blue.
6. p4 picture — a photo of a hand sketch on lined paper on a wooden desk. Top: three circles labelled "Doors Knocked", "Presentations", "Sales" — struck through in blue. A box "$'s earned today / My goal" — struck through. A box "Next 5 door focus" (kept; to be renamed per the text). Two columns: left "Talk Listen, Rate of speech, Tone, Questions, Objection handling"; "OR"; right "Intro, Discovery, Consultation, Close" — the right column crossed out with a blue X. At the bottom an oval "Start Knocking".

## The edits, as written (scope: Macro Mode ON)

- E1 Call page: remove "Who else can open this call" (CallAccessGrants) — "adds an extra step".
- E2 Live session: no "Full transcript" during the call; the transcript appears when the feedback is generated.
- E3 Copy: "prospecttoo" → "prospect too" (both places it appears: the checkbox line and the Start-a-call line).
- E4 The Start button made big and unmistakable.
- E5 Calls tab: only starting a call; the recordings list moves to its own tab, "Recordings".
- E6 Today: below "Yesterday", a "Yesterday's Metrics" section — "Next Meeting's Focus" in place of "Next 5 door focus", then Talk/Listen, Rate of speech, Tone, Questions, Objection handling each out of 100, then a "Start Knocking" button. Dials and "$ earned / my goal" are struck out; the Intro/Discovery/Consultation/Close column is struck out.
- E7 Macro Mode tab switching (Today, Pipeline, Calls) takes about a second — make it instant.
- No change: Pipeline ("exactly what I wanted").

## Flags (R3: mismatches)

- F1 — "Start Knocking" is door-to-door wording on a phone/video screen. The text asks for that button; it is built with
  the founder's words. [OBSERVED text; whether a different label is wanted is NOT DECIDED]
- F2 — "micro mode" (p3, p5) means Macro Mode (the PDF's title and every screenshot say Macro Mode). [INFERRED]
- F3 — E1's sentence "Everyone should be able to access their calls" is read as: a rep's own calls stay open to them,
  and the grant panel goes. It is NOT read as opening every call to every teammate — that would change who can hear whom.
  [INFERRED]

## Not opened

- none — all 5 pages and all 6 pictures were opened and viewed.

# RE-VERIFICATION — 2026-12-01 (founder: "review EVIDENCE.md and provide the evidence that you understand the mission")

Every source this file summarises was re-opened (R2), not trusted from the summary:
- home-screen-build/ · 10 files · 29,476 bytes · all opened. Confirmed: `#FACC15`/`#27272A` (00 l.73, 78); `79.2 → 80` (03 l.58-64);
  "No AsyncStorage" (06 l.20). **New:** F1 extends — `05-target-engine.md` l.17 calls verification "Phase 08" (its file is 09), and
  both `07-door-screen.md` and `08-logging.md` are headed "Phase 07". [OBSERVED]
- General Sales Interface PDF · 1,286,648 bytes · 3 pages · text + images re-read; p.2 "What would set us apart is the simplicity.
  No fluff." [OBSERVED]
- Gong capture · 760 PNGs, pages.txt 1,588 lines, failures.json 829 ERR_INTERNET_DISCONNECTED · the earlier OCR text was gone, so
  OCR was re-run (macOS Vision, 2,400 px tiles) on the 4 quoted screenshots; every quoted phrase recovered (224's "COACHING
  RECEIVED" reads "COACHING REC-IVED"). [OBSERVED (OCR)]
- Macro Mode ON edits PDF · 1,616,165 bytes · 5 pages, 6 pictures · read 2026-11-30; E1-E7 built (bf4f3228, d2c94707).
- Connection [INFERRED]: the p.4 sketch in the Macro edits is the home-screen-build sketch (same three dials and "$'s earned today /
  My goal"), struck through for the remote version.
Artifact: https://claude.ai/artifact/Mjq9wJe7QRRRtwyGS3xxZ7 (private).

Not opened: the 760 Gong PNGs by eye (756 not re-OCR'd today); the YouTube link on GSI p.3.

# EVIDENCE — "Macro Mode Off.pdf" (founder, 2026-12-01: "another edit list … based on the recent partner's feedback report")

Phase 0. Source: `/Users/elostate/Downloads/Macro Mode Off.pdf` · 754,848 bytes · 5 pages · opened 2026-12-01 with the Read tool
(text and each page's rendered image); every page and picture viewed.

| Page | Opened | Proof — a fact from inside |
|---|---|---|
| 1 | YES (text + image) | [OBSERVED] "1. Separate tab for recordings"; "Not much edits for Macro Mode Off, since most sections are empty due to having no Data. As we get more data, we'll be able to see if we need particular features or not." |
| 2 | YES (text + image) | [OBSERVED] "3. This should be the first page, when they open. Take calls section out delete it, then put "Start Session" BUTTON at the bottom of the page." |
| 3 | YES (text + images) | [OBSERVED] "Pipeline Section — 1. Lets take List section out, but take OPEN, CLOSED WON, CLOSED LOST add it to the top of BOARD SECTION 2. Board and List are similar to each other, they can be combined into 1." |
| 4 | YES (text + images) | [OBSERVED] "SOURCES SECTION — Take this section out"; "DRIVERS SECTION — Take this section out". |
| 5 | YES (text only — no picture) | [OBSERVED] "Summary for Pipeline Section: The only tabs remaining should only be Board, Calendar, Forecast"; "TRACKER SECTION — Add a Objection Tracker, what objections are being said during the calls. Which ones are tripping the sales rep over. So they know which objections they need work on." |

## Images, one line each (R3) — 6 pictures across pages 1-4

1. p1 — Calls with Macro Mode off: tiles "REMOTE CALLS 15 · THIS WEEK 2 · WITH AN OUTCOME 1"; "Start a call" / "Start a coaching session" with the "Enroll your voice" banner, Online video / Phone, the line "…transcribe the **prospect** too…" (space present), "Client / campaign (required)", the large gold "Start session" button and "Name the client above, then tap Start session."; below a "Calls" list (Test 1 · Nov 29 · 3:39 · Moses Maniquiz · chip "Not scored: Too little of the rep to score (under 100 words)"; Gong · in progress; New session · Sep 28 with stage chips). A green line separates the start area from the list, enclosing the list.
2. p2 — Today, with the tab bar "Today · Pipeline · Calls · Recordings" (the Macro Mode tabs): the "1 phone/video call is waiting to be scored" banner; "Hello Moses, what's our to-do list for the day?" with a typed plan ("Today I have a call with John at 9 … Needle movers: close Michelle, book John's second call."), "Plan my day"; "From your pipeline" (Give them a quote… · Test 1; send a follow up email to john · Bangladesh Airways · overdue); "Yesterday — 2 calls."; "Yesterday's Metrics" with NEXT MEETING'S FOCUS "Bangladesh Airways · Tue, Dec 1 — The last call with them has no plan for the next meeting yet", "No scored calls yesterday", five empty bars (Talk / listen, Rate of speech, Tone, Questions, Objection handling) and the glowing "Start Knocking" button.
3. p3 picture 1 — Pipeline (full tab bar: Calls, Pipeline, Accounts, Engage, Scoreboard, Coaching, Search, Library, Trackers, Market, Training, Protection), view tabs "List · Board · Calendar · Sources · Forecast · Drivers", "My pipeline", "+ New prospect"; tiles OPEN $14,000,000 (3 prospects), CLOSED WON $0, CLOSED LOST $0 — circled in blue; the Ask box; prospect cards Test 1, Bangladesh Airways $7,000,000, Airways $7,000,000.
4. p3 picture 2 — the Board view: filters Open / Any stage / Any close date / Any account / Any risk / search, "Name this view", "Save view", "Playbook · Stages · Warning limits", "3 deals · 14,000,000"; table DEAL · ACCOUNT · AMOUNT · CLOSE · LAST CALL · NEXT CALL · CONTACTS · RISK · TO DO grouped "proposal (not on the stage list)" and "No stage (not on the stage list)". The founder's blue line marks the top of the board (where the tiles go).
5. p4 picture 1 — Sources view: "0 of 3 prospects have a source"; table SOURCE · PROSPECTS · OPEN · WON · LOST with "No source set · 3 · 3 · $14,000,000 · 0 · $0 · 0".
6. p4 picture 2 — Drivers view: TWO identical "Forecast board — Due every Monday" cards (2026 Q3 · 2026 Q4 · 2027 Q1; You · $0 · $0 · Submit · Submit · Set; Download CSV), then "Drivers compare reps: pick 'My team's pipeline' above", Now / 30 days ago / 90 days ago, a table REP · OPEN DEALS · NO NEXT CALL BOOKED · OVERDUE TO-DO (You · 3 · 33% · 33%).

## The edits

- M1 Recordings in their own tab with Macro Mode off too; Calls keeps starting a call (and its tiles).
- M2 Today is the first page when Remote Sales opens; the Calls tab is deleted; a "Start Session" button at the bottom of Today (where "Start Knocking" is).
- P1 Pipeline: no List view; the Open / Closed Won / Closed Lost tiles go on top of the Board.
- P2 Pipeline views left: Board, Calendar, Forecast (Sources and Drivers out).
- T1 Trackers: an Objection tracker — which objections customers raise on calls, and which ones the rep handles poorly.

## Flags (R3)

- F1 — p2's screenshot carries the Macro Mode tab bar (Today · Pipeline · Calls · Recordings), though the PDF is "Macro Mode Off": M2 is
  read as the Macro Mode screen it shows. [OBSERVED picture; INFERRED scope]
- F2 — p4's Drivers view shows the Forecast board TWICE — a display bug. Removing Drivers removes it; the Forecast view is checked
  for the same. [OBSERVED]
- F3 — Deleting Calls removes where the Macro Mode switch lives (Calls page); the switch must move, or Macro Mode can't be turned
  off. [INFERRED from code: RemoteMacroToggle is rendered by RemoteCallsHome]
- F4 — "Start Session" replaces "Start Knocking" (the door wording flagged 2026-11-30 resolves). [INFERRED]
- F5 — The Macro Mode pipeline (praised 2026-11-30: "exactly what I wanted") is not changed by P1/P2, which describe the full view's
  tabs (p3/p4 pictures carry the full tab bar). [INFERRED]

## Not opened

- none — all 5 pages and all 6 pictures were opened and viewed.

## CORRECTION — 2026-12-01 (found while applying "Macro Mode Off.pdf")

The re-verification above and the mission artifact said the door home screen (home-screen-build) is "Not built … gated on
eight decisions". That was wrong. It IS built: `src/components/sales-coach/doorlog/DoorScreen.tsx` ("page 0 of the Home pager
(docs/2ND MAIN PANEL DASKBOARD) … three done/target dials (doors → presentations → sold) … the cash box"), first committed in
205da0cc "reachable door home screen (display) + its data route (Phase 07)" and wired in fca4f910; with MobileHomePager.tsx,
DoorDial.tsx and StartKnockingButton.tsx. Two founder-directed departures are written in its header: real logged counts (not
the prototype's +1) and the app's ember accent instead of yellow-400. [OBSERVED in code] The error: the status was taken from
the spec's own gate (02-decisions.md "STOP") without checking the code — the summary-over-source failure R2 names.

## 2026-12-01 — team feedback video (CaptureX-recording-292E651D.mp4)

Source: `/private/var/folders/gl/71jtc2xs11l2qys2f34wgl8c0000gn/T/CaptureX-recording-292E651D.mp4` · 9,866,710 bytes · opened
2026-12-01 (copied to the session scratchpad; frames taken with AVFoundation, one per second). 13.0 s, one video track
2360×1964 @ ~28.7 fps, **no audio track** — everything is on screen. Handed over by the founder for review ("we got a feed back
from our team inspect this video"). It is a screen recording scrolling a WhatsApp chat with Moses Maniquiz.

Frames (one line each, R3):
- f000 0.0 s — chat: "I added to the doc since I uploaded a recording 12:39 PM"; a Today screenshot (Macro tabs "Today · Pipeline · Calls ·
  Recordings"; "1 phone/video call is waiting to be scored"; "Hello Moses…"; "From your pipeline"; a "Yesterday — No phone or video calls
  yesterday." card crossed out with a green X; "Yesterday's Metrics" with NEXT MEETING'S FOCUS "Bangladesh Airways · Tue, Dec 1"; five empty
  skill rows; a gold "Start Knocking" button circled green). Texts: 12:43 PM "Fire bro, I see it already. Lets replace start knocking with
  Start Coaching. What is the YESTERDAY section, I want to take it out, but I don't know what it is, it could be useful"; 12:46 PM "Last edit
  for Macro Mode. The only time you can change Macro Mode on off is on Call section. Lets have it on every page but here instead. So they can
  easily go back and forth micro macro"; a Calls screenshot (Calls tab selected, "… Mode" toggle on the right); a Today screenshot with
  "Macro" handwritten in green and circled at the header's top right.
- f001 1.0 s — same as f000 (cursor over the needle movers); near-duplicate.
- f002 2.0 s — same as f000 with WhatsApp's forward / emoji icons beside the screenshot; near-duplicate.
- f003 3.0 s — scrolled down: the same two texts; the "Macro"-annotated Today screenshot now shows its "Yesterday — No phone or video calls
  yesterday." card (not crossed out in this one) and "Yesterday's Metrics"; a date chip "Yesterday".
- f004 4.0 s — scrolled further: the crossed-out Yesterday card and "Start Knocking" at top, the two texts, both screenshots, the beginning of
  "Sent you another PDF for Macro Mode Off".
- f005 5.0 s — bottom of the thread: "Sent you another PDF for Macro Mode Off 4:28 PM"; "Added a few things on the pdf. And the last 2 texts
  edits up here 8:14 PM".
- f006 6.0 s — same as f005 with forward / emoji icons; near-duplicate.
- f007 7.0 s — scrolling back up: the crossed-out Yesterday card, "Start Knocking", the 12:43 text and the Calls screenshot.
- f008 8.0 s — the first Today screenshot (needle movers through "Start Knocking"), both texts, the start of the "Macro" screenshot.
- f009 9.0 s — earlier messages: "awesome 11:50 AM"; "Yeah the Macro Mode on looks great. Ill have to check Macro Mode off 11:50 AM"; "Ill
  get it done today"; "I added to the doc since I uploaded a recording 12:39 PM"; the Today screenshot.
- f010 10.0 s — earlier still: "Sent you the edits for Macro Mode on 11:42 AM"; "It looks great bro, really great work"; "Exactly what I
  wanted"; the founder's "thanks bro, I'll get on the edits 11:48 AM"; "They're simple edits, nothing major"; "I told Chris we'll get it done
  by Friday. Do you think that's a realistic timeline?"; the founder's "we got the MVP ready so yea 11:49 AM".
- f011 11.0 s — Sunday: "True 8:37 PM"; "I didn't get to testing elostate today. I'll work on it tomorrow then set up the meetibfs 8:38 PM";
  the founder's "Yea bro test it out 8:38 PM 👍"; then the same Yesterday messages as f010.
- f012 12.0 s — as f010 with "Yea bro test it out" at the top; near-duplicate.

What is asked (the two texts the 8:14 PM message names as edits):
- V1 — the button at the bottom of Today reads **"Start Coaching"** (replacing "Start Knocking"). [OBSERVED: 12:43 PM text + green circle]
- V2 — the "Yesterday" card: crossed out; "I want to take it out, but I don't know what it is, it could be useful". [OBSERVED] — a question
  with a leaning, not a settled instruction.
- V3 — the Macro Mode switch on **every page**, at the top right of the Remote Sales header (the green "Macro" circle), instead of only on
  Calls. [OBSERVED: 12:46 PM text + annotation]

Findings:
- F1 — V1 conflicts with the Macro Mode Off PDF's M2, which says "Start Session" (above). The PDF arrived at 4:28 PM; the 8:14 PM message
  marks these 12:43/12:46 texts as edits to apply alongside it, and the founder now hands them over as the new revision. Applied: "Start
  Coaching". [INFERRED from the message order]
- F2 — The screenshots predate the Macro Mode Off edits (they still show the Calls tab and "Start Knocking"); today's Today ends with the
  Start a call panel ("Start session") and, in Macro Mode only, the switch at the bottom (M2/F3 above). [OBSERVED in code: RemoteToday.tsx]

Not opened: none of the video's frames was skipped (13 of 13 viewed). The PDFs and folders it mentions were not reopened.

## 2026-12-01 — second recording checked (CaptureX-recording-C15A99C3.mp4) — not for this project

Source: `/private/var/folders/gl/71jtc2xs11l2qys2f34wgl8c0000gn/T/CaptureX-recording-C15A99C3.mp4` · 7,236,491 bytes · 12.8 s, video
only. Opened at the founder's request (picker 2026-12-01: "Review C15A99C3") after the same 292E651D video was sent three times
(identical file, sha256 fbfd1732…).
- f000–f003 — Moses's feedback on a **different product (the face-care app)**: an event question ("Yes, like prom, graduation photos, a
  wedding or a big date / No", "What's the event? (optional)"), a "Save your results. So your face map and plan stay with you" sign-up
  screen and a "Welcome back. Sign in to see your face map and plan" screen; texts "lets take the (optional) part out" and "Then on the
  save your results and welcome back page", then a deleted message (the second instruction is incomplete).
- f004–f006 — personal conversation, no product content; not recorded here.
- f007–f012 — WhatsApp's empty start screen.

Finding: nothing in this recording applies to EloState / TeamPilot. [OBSERVED] The face-care feedback belongs to that project.

Not opened: none of the 13 frames was skipped.

## 2026-12-02 — Phase 19 source (Trackers & themes)

Source: `docs/ELOSTATE-REMOTE-SALES-BUILD-PLAN/BUILD-PLAN/reference/gong-teardown.json` · 204,005 bytes · opened 2026-12-02.
Records read (R2, three by id, different fields):
- F11.7 "Pre-built 'AI trackers by Gong'" — What: "Pricing, objections, risk signals etc.; activate only; not editable; no
  credits." Ui: "Activate toggle." Source help.gong.io/docs/about-trackers.
- F14.1 "Theme analysis" — What: "Input: a question + call filters. Output: themes with summaries, sub-themes, quotes and links
  to calls. Runs up to six hours." Data: `theme_analyses(...)`, `themes(analysis_id, parent_id, title, summary, quotes jsonb,
  call_ids uuid[])`.
- F14.5 "Shared list, permission-filtered calls" — What: "Analyses are listed for everyone with the page permission, but each
  viewer sees only calls they can access." Api: "RLS on call links".
Also read: F14.2 (runs only on tracker-flagged calls), F14.3 (monthly quota), F14.4 (turn a theme into a tracker), F14.6 (market
page, INFERRED). Our wording throughout; Gong is research only.

Not opened: the comparison JSON beside it (gong-vs-elostate-comparison.json) — the 2026-11-30 gap scan supersedes it.

## 2026-12-15 — Eloguard module (peer request relayed from the founder)

Sources opened (R1):
- `/Users/elostate/Desktop/REPOS/ELOGUARD-EXTENSION/manifest.json` · 1,858 bytes · opened 2026-12-15 — name "Eloguard", version
  "0.1.0", minimum_chrome_version "120", options_page "options.html", host_permissions `<all_urls>`. The folder's other files
  (background.js, content.js, main-world.js, popup/options/warning pages, fonts, icons) were copied unchanged, not read line by
  line; a grep found the client's name in six of them, which is why the package stays behind sign-in.
- `src/app/extension/download-sales/page.tsx` · 8,746 bytes · opened 2026-12-15 — the pattern followed: manifest-sourced version,
  a STEPS array (unzip, chrome://extensions, Developer mode, Load unpacked, pin) and a download button.

Screenshots, `/Users/elostate/Desktop/REPOS/FRENDZ-GUARD-BUILD-PLAN/screens/` (R3, one line each; "public" = used on /eloguard):
- banner-gmail.png · 39,460 — red "this message looks like a scam" banner over a Booking.com verification-code message; names a
  place tied to the client → not public.
- block-page.png · 103,456 — light "This is a fake website", secure-id.xyz imitating Booking.com (extranet), Back to safety.
- dark-block-page.png · 94,944 — same in dark, booking.com.secure-id.xyz → public.
- dark-dashboard-accounts.png · 200,808 — nine account cards including client-specific platforms → not public.
- dark-dashboard-activity.png · 181,997 — 13 blocked/warned rows; two rows name a client-specific platform → not public.
- dark-dashboard-extensions.png · 77,531 — "Coupon Helper (test)" high risk; text names the client's business type → not public.
- dark-dashboard-overview.png · 137,434 — "This computer is protected", 4 / 13 / 5/9 / 1, seven-day bar chart → public (hero).
- dark-popup-blocked.png · 53,916 — popup "Fake Booking.com (extranet) site", 9 of 9 on → public.
- dark-warning-page.png · 124,068 — "This may be a fake website", bookinq-partners.com → public.
- dashboard-about.png · 86,012 — version 0.1.0, extension ID, "Data that leaves this PC: None", accounts list → not public.
- dashboard-accounts-form.png · 217,395 — Slack password form open; client-specific platforms → not public.
- dashboard-accounts.png · 200,603 — light Accounts; client-specific platforms → not public.
- dashboard-activity.png · 173,806 — light Activity, 12 rows; client-specific platform → not public.
- dashboard-blocked.png · 74,133 — "Block a site" input and block list with booking-guest-verify.com → public.
- dashboard-extensions.png · 77,440 — light Extensions; names the client's business type → not public.
- dashboard-overview.png · 157,036 — light Overview, 3 / 12 / 5/9 / 1.
- dashboard-protection.png · 130,838 — the nine protections with descriptions; one names a client-specific platform → not public
  (the nine titles were used as card titles).
- overlay-scareware.png · 60,151 — "This virus warning is fake", Leave this page → public.
- popup-blocked.png · 53,619 — light version of dark-popup-blocked.
- popup-genuine.png · 54,240 — "Real Booking.com (extranet) login", account.booking.com → public.
- popup-neutral.png · 48,163 — "Not a work site", www.example-bakery.com.
- warning-page-continue.png · 105,908 — warning page with the "Why is this safe?" box focused.
- warning-page.png · 105,397 — light warning page, bookinq-partners.com.
- `ELOGUARD-EXTENSION/icons/icon-128.png` — black shield, yellow rim and check, transparent, no text → public logo.

## Eloguard build refresh — 2026-12-15 (peer: security audit, 11 fixes)

- `ELOGUARD-EXTENSION/` vs `extension-eloguard/` — `diff -rq` after copy: identical apart from the source folder's `.DS_Store`
  (not copied). Six files changed: background.js, content.js, main-world.js, options.js, popup.js, warning.js (453+ / 179−).
  manifest.json unchanged: version "0.1.0", same pinned `key`, so the extension ID is unchanged.
- `ELOGUARD-EXTENSION/manifest.json` re-diffed 2026-12-15 after the peer's bump: the only change is line 4, `"version": "0.1.0"` → `"0.2.0"`;
  key unchanged, so the ID holds; download name becomes eloguard-0.2.0.zip.
- `FRENDZ-GUARD-BUILD-PLAN/README.md` · 2,557 bytes · opened 2026-12-15 — line 13 "312 unit tests (audit 2026-12-15)",
  line 14 "52/52 real-browser smoke checks (6 runs); 21/21 genuine sites with no false alarm" → the /eloguard "Tested." line.
- `ELOGUARD-EXTENSION.zip` (0.3.0, SHA-1 239db1e2d6277613d4fe4025cd13a0671bad13d6, the peer's rebuild) — 23 entries, the same
  23 paths as tracked `extension-eloguard/`; no dotfiles, no keys. Six files changed: background.js, content.js, manifest.json,
  options.css, options.html, options.js. manifest.json: version "0.2.0" → "0.3.0", adds `externally_connectable`
  ["https://elostate.com/*"], same `key`. Download name becomes eloguard-0.3.0.zip.
- `FRENDZ-GUARD-BUILD-PLAN/EVIDENCE.md` line 318 "vitest 334/334 (22 new in tests/aiopinion.test.ts) · smoke 52/52" → the
  /eloguard "Tested." line now says 334 (the plan README line 13 still says 312, written before the AI-opinion tests).

[OBSERVED] Every public claim on /eloguard is one of the peer's verified facts or text visible in a public screenshot.

Not opened: `ELOGUARD-INSTALL-GUIDE.pdf` (on-disk PDF rule; the install steps follow the standard Load unpacked flow and the
popup's "Open dashboard" button seen in the screenshots), `docs/06-UI-SPEC.md` in the plan folder, the logo SVG in icons.ts (the
PNG icon was used), and the `keys/` folder (never opened, never copied).
