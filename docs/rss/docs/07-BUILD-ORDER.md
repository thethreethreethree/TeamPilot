# 07 — Build order

Phases are ordered by dependency and by how early each shows something real. **No day estimates.**
Each phase ends in something you can open and look at. Every phase runs under BUILD-STARTER V6,
ELOSTATE's CLAUDE.md and the TBC protocol. Each phase gets its own `docs/tbc/<date>-rss-pN/` record,
and `npm run check` must be green before the next phase starts.

## Phase 0 — Foundations

1. Copy `src/lib/coach/remote/*` and `tests/*` into the repo (README-PLACEMENT). `npm run check` is green.
2. Apply `0271` via `npm run db:apply`.
3. `POST /api/team/set-manager` + a manager picker on the Team page.
4. **Looked at:** an admin sets managers for a real team, and the Team page shows the tree.
5. Re-score fix in `pitch-score/route.ts` + provenance + archive + audit row.
   **Looked at:** a rep's API re-score is refused with a 403 and a dispute hint; a manager re-score
   asks for a reason; the old version appears in the archive.
6. `ai_usage` writes in the `llmCall` chokepoint + vendor cost view.
   **Looked at:** the vendor cost view shows cost per session for yesterday, with "price missing"
   until prices are entered.
7. Sign-in route with `login_attempts` (lockout waits for D4).
8. **Switch existing policies to the tree, per company, once that company's managers are set**
   (`0252:239`, `0084:40`, 0259). Alert fan-out moves to `managerChain()`.
   **Looked at:** a manager sees only their team; the CEO still sees everyone (D2).

## Phase 1 — Remote capture

1. Before applying 0272, search the repo for every `context` comparison (`'in_person'`, `'video'`)
   and make sure each handles `'phone'`.
2. Apply `0272`. Phone as a channel in the start-session UI.
3. Required outcome sheet on close (`closeWithOutcome()`), phone/video only.
4. Stage chips. Closed failure reasons written by the pipeline and shown in words.
5. Upload limit from D16; `TOO_LARGE` shown; completion notice.
   **Looked at:** a phone call recorded, closed with "Follow up", then watched through every stage
   to Ready. A deliberately silent file shows "No speech heard".

## Phase 2 — Remote session page

1. Apply `0273`. Pipeline computes `session_interaction_stats` per transcript version. Backfill
   existing remote sessions through the existing backfill drain.
2. Player on the session page; talk-time lanes; speaker isolation.
3. Stat strip with the rep's own averages; transcript search + click-to-seek; comment mentions and
   visibility.
   **Looked at:** a real 20-minute call shows lanes that match what you hear.

## Phase 3 — Remote scoring

1. Apply `0274`. Scorer reads `rubric_config` through `rubricFor(channel)` instead of the
   hard-coded import. The door channel keeps today's rubric byte for byte (regression test: same
   score on the same transcript).
2. D6 caveat on remote score panels. N/A per element. Scoring floor (D5).
3. Keyword trackers: manager screen, hits computed on transcript land, chips on the session page.
   **Looked at:** a manager adds "Competitors: spectrum, xfinity"; the next call shows the hit at
   the right second.

## Phase 4 — Coaching loop

1. Apply `0275`. *Request feedback* button; listen events from the player.
2. Inbox columns and filters on Coach Assessment.
3. Coaching metrics page, which shows the D8 line until D8 is decided.
   **Looked at:** a rep requests feedback; the manager sees it in the inbox; the manager comments;
   the request shows closed.

## Phase 5 — Find and reuse

1. Read the live transcript table (0269) and add a full-text index on it in its own migration.
2. Apply `0276`. **Wire `rss_share_granted()` to `recording_share_events` (0260)**, then delete the
   raise.
3. Filters, saved searches, global search, snippets, library, CSV export, downloads.
   **Looked at:** search "contract" across the team; clip the best answer; add it to *Team
   examples*; a peer plays it only after the rep approved it.

## Phase 6 — Follow-through

Callback to-dos into Tasks · AI-suggested outcome beside the rep's · Ask Coach multi-turn with
citations · questions across sessions.
**Looked at:** a call where the customer says "call me Thursday" produces a Thursday task.

## Phase 7 — Training

Apply `0277`. Scenarios, assignments, due dates, practice follow-up chat. New
`manager_notifications` type in its own migration, after reading `0242:78`. Voice role-play only if D9 says so.
**Looked at:** a manager turns a real call into a scenario and assigns it; the rep sees it with a
due date.

## Phase 8 — Protection

Apply `0278`. Audit rows from every sensitive route · retention setting read by the purge cron ·
erasure job · trim with reprocess · redaction only if D15 says on.
**Looked at:** an erasure request for a phone number removes that customer's sessions, and the
audit log shows who asked.

## Phase 9 — Reach

Apply `0279`. Webhook sender · Google and Microsoft sign-in · CSV team import.
**Looked at:** a test endpoint receives a signed `session.scored`, and `verify()` accepts it.

## Phase 10 — Share with customers (founder picker 2026-11-28 "Customer share links")

Apply `0399`. A rep shares a whole call or a clip with a customer by link: an expiry, a revoke, the token stored only as
a hash. The public page shows the shared part's transcript and its audio; each open is counted for the rep. **Switched
off** platform-wide until the recording-notice wording (D11) is settled: nothing can be shared and every link answers
"sharing is switched off" until the founder turns `EXTERNAL_SHARING_ENABLED` on. A call with an active hide, or one
erased, can't be shared and its links stop.
**Looked at:** with sharing off, the share button explains why; on a preview with it on, a link opens the clip signed out.

## Phase 10b — Call embeds (founder picker 2026-11-29 "Call embeds, switched off")

Apply `0405`. Under the same switch as share links (D11): a **player** link — the whole recording only, for another
site's page (never a clip; only for a call with a recording and no active trims), with an embed code; and the
**internal embed** code — the call in a frame for someone signed in to EloState who may see it, read through their own
access. A browser doesn't pass the EloState sign-in to a frame inside another site, so there the internal embed says so
and offers "Open this call in EloState" (nothing about the call shows). Only `/embed` pages may be framed by other sites.
**Looked at:** with sharing on, a player plays in a test page; the internal embed plays on our own site and offers
"Open in EloState" inside another site.

## Phase 11 — Score visibility (founder picker 2026-11-29 "Score visibility")

A company admin sets, per scorecard (rubric version), who sees its results: **the scored rep and their managers**
(today's rule, the default), **everyone in the company**, **managers and above** (not the scored rep), or **company
admins only** (Gong's "scorer only": an AI score has no person who scored it, so it goes to the admins, who manage the
setting). The setting is append-only (the latest is in force) and applies to every result of that scorecard, past and
future. A call's scorecard is its channel (in person; phone & video — review 0402), and what is built from the scores
follows the setting too: the scored recordings list and the patterns. One database function decides; the row policies on scores call it and every server read of scores asks it,
so no screen re-derives the rule (§2.2). A result someone can't see is left out; a restricted result a person can see
carries a badge saying who else can. Not built: a per-call override by a manual scorer (Gong lets one; our manual path
is a manager's logged correction of an AI score, not a separate score).
**Looked at:** set "managers and above" on a scorecard; the rep's score screens no longer show those scores; the
manager's do, with the badge.

## Phase 12 — AI usage meter (founder picker 2026-11-29 "AI usage meter")

Apply `0403`. A company admin sees, by month, which features used AI for their company and how much: calls, text
read and written (tokens), audio transcribed (minutes) — from the ledger every model call already writes (ai_usage,
0272). **No prices, credits or limits**: those are the founder's pricing decision (F11.6, F14.3, F28.1–F28.6 stay
open). ELOSTATE's own background work (no company) isn't shown to anyone but the vendor. A feature's name is ours,
from the engine each call is attributed to; a test fails when a new engine has no name.
**Looked at:** Protection → AI usage shows this month's features with their counts, or says nothing is recorded yet.

## Phase 13 — Health-detail redaction (founder picker 2026-11-29 "Health-detail redaction")

Apply `0404`. A company admin can switch on, per company (off by default), removing health-type personal details from
new transcript lines, on top of today's number removal (D15): dates (written, numeric and spoken), ages, ID-like codes
and numbers after an ID word, street addresses and ZIP codes given as such, email addresses and links, and a
profession named about a person ("I'm a nurse"). Applied where every line is stored (the D15 helper), so the AI, search,
exports and the call page never see them. Stated limits, on the setting itself: names and medical conditions aren't
caught (they need a language model reading each line); the audio isn't changed; lines already stored stay as they
are. If the setting can't be read when a line is stored, the line is redacted (keeping details a company asked to
remove is the worse failure). The product makes no compliance claim about it (that wording is the founder's).
**Looked at:** switch it on; a new call's "born March 3rd 1985, I'm a nurse at 12 Oak Street" reads with each part removed.

## Phase 14 — Coaching gaps (founder picker 2026-11-30 "Coaching gaps")

From the gap scan (`docs/audits/2026-11-30-gong-gap-scan.md`): four coaching rows marked PARTIAL. Built in order; each
part ends in something visible.

**14a — Feedback given in person; fuller coaching metrics (F16.3, F16.8).** Apply `0415`. On a finished call, a manager
the reporting tree allows can say they gave the rep feedback in person ("Mark feedback given") and can take the mark
back. No text, so no call words or customer details are kept. The mark counts as feedback under D8 (Gong's rules count
it) and answers an open feedback request on that call. The coaching metrics gain two columns: "Calls with a score
changed" (manager score corrections) and "Feedback given in person". They also gain a call filter (phone or video). The
CSV carries the same columns. **Looked at:** mark a call as coached in person; the rep's open request closes; the
manager's "in person" count rises by one; the phone/video filter narrows every count.

**14b — Learning resources on a low score (F15.16).** A manager attaches resources (a title and a link) to a scorecard
element. When a call misses that element, or only partly hits it, the call page shows them in a card under the score,
for the rep and for the manager. **Looked at:** attach a link to an element; open a call that missed it and see the card.

**14c — Practice for an upcoming call (F17.12).** On a deal with a next call booked, the rep can start a practice built
from the deal: its stage, the risks and next steps from its brief, and the roles and job titles of the people on it.
It is put together when asked and never stored. Names (the deal's, the company's, every contact's), emails, links and
long numbers are taken out before it reaches the roleplay, and a brief that quotes a call hidden from the rep isn't
used. **Looked at:**
open a deal with a next call and press "Practice this call"; the roleplay opens with the deal's context.

**Not in this phase:** "Calls attended" (F16.8) needs live-call attendance, which isn't recorded today. It stays out
until attendance exists, rather than being shown as zero.

## Phase 15 — Call handling gaps (founder picker 2026-11-30 "Call handling gaps")

From the gap scan: four call-handling rows marked PARTIAL. Built in order; each part ends in something visible.

**15a — Skipped and failed calls report (F5.9).** For managers and admins, one list of the company's calls that weren't
processed, and why, in plain words. It covers the calls they may see, over a chosen period, with a count per reason and
a link to each call. **Looked at:** a call that failed transcription shows on the list with its reason.

**15b — Share a call with a colleague (F9.10).** Anyone who can open a call can share it with someone in the company,
with a short note. The colleague is told in the bell and can then open that call, the same way an admin's access grant
lets them. A call hidden by a company phrase can't be shared. The sharer can take the share back. **Looked at:** share
a call with a teammate outside your team; they get a bell note and can open it.

**15c — Make one call private (F9.19).** A call's rep can make it private: then only the rep, the managers over them
and the company's admins see it (founder picker 2026-11-30 "Managers keep seeing it", 0419 — so coaching and the numbers
can't be gamed), through the same rule that hides a call by a phrase, so every list, search and export honours it.
Colleagues and anyone it was shared with stop seeing it. The rep can make it visible again. **Looked at:** make a call private; your manager no longer sees it in the calls list or search.

**15d — Hashtags in comments (F9.8).** A `#tag` in a call comment is searchable: search finds the calls whose comments
carry it, and a tag in a comment links to that search. **Looked at:** comment "#pricing" on a call; searching #pricing
finds it.

## Phase 16 — Search depth (founder picker 2026-11-30 "Search depth")

From the gap scan: three search rows marked PARTIAL. Built in order; each part ends in something visible.

**16a — More call filters (F12.1).** Call search gains: call length (minutes, at least / at most); the call's account
and deal; calls with comments (any, or only ones sent to the rep); and the rep's longest monologue, how interactive the
call was, and patience (the conversation stats already on each call). Saved and followed searches carry them.
**Looked at:** find the calls over 20 minutes on one deal where the rep's longest monologue was over two minutes.

**16b — Scorecard filter (F15.18).** Search by which scorecard scored the call: the phone & video rubric, or the door
rubric (calls scored before the phone & video rubric was approved). **Looked at:** filter to calls scored with the
door rubric.

**16c — Tracker window and scope (F11.3).** A keyword tracker can count only the first or last part of a call (by
minutes or by percent), and only calls at a chosen deal stage. New calls are counted that way; a "re-count" applies it
to past calls, as changing the tracker's words already does. **Looked at:** a tracker for "sign up today" set to the last
25% of the call finds it there and not in the opening.

**Not in this phase:** participant filters (who attended or was invited) need meeting invites, which aren't imported;
and/or logic across filters stays "all of these".

## Phase 17 — Board recipes and adoption (founder picker 2026-11-30 "Board recipes and adoption")

From the gap scan: four rows marked PARTIAL. Built in order; each part ends in something visible.

**17a — Ready-made deal-board views (F20.13).** The deal board offers a few views that come with the product, next to
each person's saved views: deals at risk, closing this month, close date passed, next quarter's pipeline, deals with a
warning flagged. They use the board's own filters (nothing new is stored) and can be saved as a personal view.
**Looked at:** pick "Closing this month" and the board shows only open deals expected to close this month.

**17b — Adoption by deal (F18.1, F18.2).** The adoption board can count by deal as well as by call: of the deals that
had a call in the period, the share where the tracked message was said on at least one of them. **Looked at:** switch
to "By deal"; a deal with three calls counts once, said if any call said it.

**17c — Win rate said vs. not said (F18.5).** In the by-deal view, each message shows the win rate of closed deals
where it was said against those where it wasn't, with how many deals each side rests on. Below five closed deals on
either side it shows no rate. It is labelled as what happened alongside, not proof that saying it caused the win.
**Looked at:** a message said on 8 of 12 closed deals shows "won 6 of 8 when said · 1 of 4 when not".

**Not in this phase:** per-tracker filters inside one board (e.g. discovery calls only) and ramp time — the board keeps
its period and team filters; a tracker's own call types and dates already limit what it counts.

## Phase 18 — Objection tracker (founder "Macro Mode Off.pdf" p.5; picker 2026-12-01 "AI read per call")

"Add a Objection Tracker, what objections are being said during the calls. Which ones are tripping the sales rep over.
So they know which objections they need work on."

**18a — Read each call's objections.** After a phone or video sales call is transcribed, one AI read lists the
customer's objections, each as one of a fixed set of types (price, timing, already has a provider, needs to think, not
the decision maker, no need, trust or risk, other) with the line it was said on, and whether the rep handled it (the
customer accepted the answer or moved on) or not. Stored per call and transcript version; no customer words are copied
(the line number points into the transcript), so legal erasure reaches it through the call. A read that can't be used is
said, never stored as "no objections". The control gate (§3.4) applies as to every AI read.

**18b — The tracker.** On Trackers: per objection type, over 30 or 90 days, how many calls it came up on, how often the rep
handled it, and the handled rate — weakest first, so the top rows are what to work on. Per rep for managers (their tree);
a rep sees their own. Each type opens its calls at the line it was said. A "Read recent calls" button reads back calls
from before it existed (bounded, managers only).
**Looked at:** a call where the customer says "it's too expensive" and the rep moves on without answering shows under
Price as not handled, linking to that line.

## Phase 19 — Trackers & themes (founder picker 2026-12-01 "Trackers & themes"; 2026-12-02 "Theme → tracker")

From the gap scan: F11.7, F14.1, F14.2, F14.5 marked PARTIAL, plus F14.4. Source: `BUILD-PLAN/reference/gong-teardown.json`.

**19a — Ready-made trackers (0423, F11.7).** On Trackers, a pack of six ready-made keyword trackers (pricing, next
steps, other providers, timing pushback, decision makers, contract) a manager switches on with one click. The words come
from the pack, never the browser, so they can't be edited; one copy on per company.

**19b — Theme Spotter (0424, F14.1, F14.2, F14.5).** On Market, a manager asks a question over the customers' side of
the last 30 or 90 days of phone/video calls (optionally only calls where a tracker fired) and gets themes, sub-themes and
supporting lines that open the call. Lines are stored as references and read back through the viewer's own access; an
analysis that read a call the viewer can't open isn't shown to them. 20 analyses per company per month.

**19c — Track this theme (F14.4).** Each theme can become a customer-side smart tracker, with example sentences taken
from the theme's own wording (never a customer's line) that the manager can edit first.
**Looked at:** ask "Why do customers hesitate on price?", open the result, press Track this theme, then see the new
tracker on Trackers.

## Phase 20 — Engage to-dos & flows (founder picker 2026-12-03 "Engage to-dos & flows")

From the gap scan: F26.3 (no snooze, no single list) and F26.9 (no step-level metrics, no drill to people) marked
PARTIAL; re-checked against the code 2026-12-03 (no snooze, no step stats). Source: `BUILD-PLAN/reference/gong-teardown.json`.

**20a — One list for the day (F26.3).** Today, the rep's first page, lists their Engage flow steps due by the end of
their day beside the day's calls and deal to-dos, each opening Engage. A failed read says so, never "nothing due".
**Looked at:** a flow step due today shows on Today under the day's calls.

**20b — Snooze a step (0425, F26.3).** On Engage, a step can be snoozed until tomorrow, for 3 days or for a week. It is
a row like every other move on an enrolment (append-only); the step then says "Snoozed until …" and drops off today's
list, and doing the step ends the snooze. Snoozing never brings a step forward. **Looked at:** snooze a due step for 3
days; it leaves Today and shows its new time on Engage.

**20c — How each step performs (F26.9).** On Engage → Analytics, a flow opens to its steps: for each, how many were
done, skipped, and (for calls) the connect rate, counting activities, not people; each count opens the people behind
it (up to 200). **Looked at:** open a flow's steps and the people who skipped step 2.

## Phase 21 — Question trackers (founder picker 2026-12-03 "Question trackers")

From the re-checked gap list (`docs/audits/2026-12-03-gap-recheck.md`): F11.2 STILL OPEN — smart trackers take example
sentences only, and nothing warns when a new tracker repeats one already on. Source: `BUILD-PLAN/reference/gong-teardown.json`.

**21a — A tracker written as a question (0426, F11.2).** On Trackers, a third kind, "A question": one plain question
(10–200 characters), e.g. "Did the customer say they're tied into a contract?", and a side. It is a smart tracker
(same 10-tracker cap, same one AI read per call, same hits, backfill and screens); the read reports a line only when
it clearly answers yes. The question is fixed for the tracker's life, like its words. **Looked at:** add a question
tracker; its backfill finds lines on past calls; the list shows it as "Question".

**21b — Similar-tracker warning (F11.2).** While a tracker is written, a live tracker with the same name or mostly the
same words is named under the form ("This looks like …, already on"); saving is still allowed. **Looked at:** start a
tracker that repeats one already on and see the warning.

## Phase 22 — Ask across saved work (2026-12-03; recommended option of the Phase 22 picker, which failed to open twice; 22b resumed by founder picker 2026-12-05)

From the re-checked gap list: F13.10 and F13.11 STILL OPEN. Re-read against the code before building: Search and a
Library folder already ask over their newest 10 calls (F13.10 mostly built, 2026-11-26); what is missing is the deep
read past 10 there, and saved documents. Files uploaded as context stay open: storing uploads needs a storage and
erasure decision. Source: `BUILD-PLAN/reference/gong-teardown.json`.

**22a — One Ask box everywhere (F13.10).** Search and Library folders use the same Ask box as deals and accounts: the
newest 10 calls, or a deep read of up to 50, 10 at a time. A deep answer's chips name every call it cites.
**Looked at:** a search with more than 10 results offers "Ask all … calls (deep)".

**22b — Saved documents (F13.11).** An Ask answer can be saved as a document with a title; it keeps the calls it was
written from. Its owner can revise it with an instruction ("shorter", "add a part on pricing"): the AI rewrites it
from the same calls, and the new text is a new version (append-only); earlier versions stay readable. A document is
its owner's, like a saved chat. Erasing a customer deletes every document drawn from one of their calls.
**Looked at:** save an answer, revise it once, open the earlier version.

## Phase 23 — Time per topic (founder pickers 2026-12-05 "Time per topic", "Add to the existing read")

From the re-checked gap list: F10.11 PARTIAL — the share of calls per topic and per tracker is built
(coverageShare.ts, 2026-11-25); time per topic was missing because calls carry no topic times (topic sections run only
on request, founder picker 2026-11-27). Source: `BUILD-PLAN/reference/gong-teardown.json`.

**23a — Topic times from the read every call already gets.** The per-call intel read (salesIntel.ts), which names a
call's topics, now also returns the numbered-line ranges where each topic was discussed (at most 5 per topic). Each
topic's time is the sum of its lines' times (a line lasts until the next, a pause capped at 90 s); stored on the same
event (intel-v2). A bad range drops only the time, never the topics or competitors. No extra AI call; on-request topic
sections are unchanged. Calls read before this have no times.

**23b — Minutes per topic for the team.** On Coaching → What the team's calls cover, each topic shows the average
minutes a call spent on it when it came up, and the note says how many calls the minutes come from.
**Looked at:** after a new phone/video call, its topics show minutes on the team panel.

## Phase 24 — Must-listen lessons (founder picker 2026-12-05 "Mandatory-watch lessons")

From the re-checked gap list: F17.2 PARTIAL — a lesson can point at a library call or clip (0359), but the rep opens
it in the library and ticks the lesson by hand; Gong's "Mandatory watch: no skip, no speed-up" was missing. Source:
`BUILD-PLAN/reference/gong-teardown.json`. Migration 0428.

**24a — Must listen in full.** In the course editor, a lesson with a library call gets "Must listen in full". The rep
plays it inside Your courses: normal speed only, no jumping past what they've heard, pause allowed. Starting it writes
a listen row with the recording's length (a clip's span, else the call's audio length; a lesson whose length isn't
known can't be made must-listen). "Mark done" is refused by the server until a start has been open that long
(listenedThrough). The course grants nothing the library wouldn't: removed, hidden, not in a company folder or not
shareable to this rep → refused. What it proves: the time passed with the lesson started — not attention.

**24b — Erasure fix found while building it.** A lesson pointing at a call's library item blocked that call's legal
erasure (foreign key; 0 such lessons existed on production). Erasure now clears the pointer (and must-listen) on every
version of the lesson before deleting the item; the manager's lesson text stays.
**Looked at:** on a phone, start a must-listen lesson, lock and unlock the phone and use its lock-screen controls to skip ahead (the playhead comes back), let it play, mark it done.

## Phase 25 — Door session stats (founder picker 2026-12-05 "Door session stats"; 2026-12-06 "keep word times")

From the re-checked gap list: F10.14 STILL OPEN — no time-to-pitch or close-attempt counts on door pitches. Door pitches
had no clock: Scribe returned each word's time and the worker kept only the text. Source:
`BUILD-PLAN/reference/gong-teardown.json`. Migration 0431.

**25a — Timed, speaker-labelled transcripts.** The door worker asks Scribe to tell the voices apart (diarize, as remote
calls already do) and keeps its word times as timed lines (a line ends at a new speaker, sentence punctuation, a 1.5 s
pause, or 40 words), each with its speaker, redacted exactly as the transcript is. If redacting line by line could keep
anything whole-text redaction removes, no lines are stored.

**25b — Door stats from the read each pitch already gets.** The per-pitch analysis (v3) reads numbered lines and also
names which speaker is the rep, the line of the rep's first question, where the pitch started, each objection and each
close attempt. Who said each line comes from the recording (A39); a moment on the wrong speaker's line is dropped. Stored as
the pitch's door stats with the lines' times (from the start of the recording). A pitch with no times gets counts only.
On the pitch page: "At the door" and the transcript with times and those lines marked. On Pitch Performance: the last
30 days' averages, each saying how many pitches it rests on. No targets (docs/rss 04).
**Looked at:** record a door pitch on a phone; its page shows first question and pitch times, objections, close
attempts, and the transcript with times.

**Not in this phase:** matching the rep's enrolled voice (the read picks which speaker is the rep, once — residual R1)
and a player on the door pitch page.

**25c — Door player (2026-12-06, residual R3).** The door pitch page plays the recording. The pitch detail route signs the
stored recording for 15 minutes only after the caller's own access rules returned the pitch (rep or their managers); the
storage path is never sent. Tapping a line's time in the transcript plays from that line. No recording (never uploaded,
erased, trimmed by retention) → no player, never a dead one. Audio is not redacted (D15 covers transcripts only).
**Looked at:** open a door pitch with a recording; it plays, and tapping a time jumps there.

**25d — Door conversation (2026-12-06; F9.3, F10.1, F10.2, F10.3, F10.5).** The door pitch page shows who talked when
(Rep / Customer lanes; tapping a stretch plays it) and four numbers: rep talk share by time, longest rep monologue,
longest customer story, patience. The same definitions remote calls use (remote/stats.ts), on the door pitch's timed
lines; computed by the detail route, not stored. Shown only when the read named the rep among the recording's
voices; otherwise no numbers. Questions per hour and interactivity are left out: both average over an hour or 5-minute
windows that a 1-3 minute door pitch can't fill.
**Looked at:** open a door pitch recorded from 6 December; Conversation shows both lanes and the four numbers.

**25e — Door talk averages (2026-12-06).** The worker keeps the four talk numbers with the door stats when it writes them
(field_stats.talk; no schema change, still v1), so Pitch Performance's "At the door · last 30 days" adds rep talk share,
longest monologue, longest customer story and patience without reading any transcript. Each says how many pitches it rests
on; a pitch where the read named no rep adds nothing to them.
**Looked at:** after a few door pitches from 6 December, Pitch Performance shows the four talk rows with their counts.

**25f — A recording that won't play says so (2026-12-06).** Production holds 43 door recordings stored as WebM and 30
labelled "audio/m4a" [OBSERVED, storage metadata]; whether every phone browser plays them is unknown. If the player
can't load a recording (format, or an expired link), the page says "This recording won't play in this browser" and
the transcript times stop being play buttons, rather than a player and buttons that do nothing.

**25g — Door stats backfill (2026-12-06, founder: yes, stats only).** Old door pitches get the timed lines and door
stats the new pages show. The pitch cron, when no live pitch is waiting, takes two analyzed pitches per run that have
no door stats, re-transcribes the stored recording with speakers (or reuses lines already kept) and runs the door read.
It writes ONLY pitch_transcripts.lines and pitch_analyses.field_stats; text, scores, summaries and status are never
touched, so no score or trend anyone has seen moves. Each attempt and result is appended to the event log
(doorlog.stats_backfill); a pitch with a result, or two attempts, is never picked again — no pitch is paid for twice.
Scope at the start [OBSERVED 2026-12-06]: 145 stored recordings, 442.7 minutes, 126 analyzed; about an hour of cron
runs to finish.
**Live check of the v3 read (R2), 2026-12-06:** synthetic 15-line door pitch, customer speaking first, real model
(deepseek-v4-flash), usage meter stubbed: rep named correctly 3 of 3 runs; first question, pitch start, 3 objections and
2 close attempts all on the right lines in the run printed.

**25h — Backfill overlap guard (2026-12-06).** The cron fires every minute and one backfill run can take longer, so two
runs could pick the same pitch before either logged its attempt and pay for it twice. A run now reads the last 5 minutes
of its own log and stands down while an attempt there has no result. A run killed mid-pitch costs at most 5 idle minutes;
the pitch's second try then follows the 25g rule. Production before the guard [OBSERVED]: 6 attempts, 6 results, no
pitch attempted twice.

**25i — The backfill's pool is fixed (2026-12-06).** Only analyses written before Phase 25 (before 2026-12-06T00:00Z) are
the backfill's to fill; later pitches get their stats from the worker. A later pitch the read finds no moments in would
otherwise join the pool for good, and enough of them would fill the 200-row read and stall the sweep. No door pitch
arrived between 2026-11-04 and the cutoff, so none is left out.

**25j — An empty door read explains itself (2026-12-06).** 2 of the first 10 long two-speaker pitches backfilled (both
sold) came back with no rep and no moments. Each backfill result now records, as counts only, whether the read named a
rep and how many of the moments it gave survived the checks — so an empty read shows whether the model named nothing or
the checks dropped it. A live check on a made-up 53-line pitch read correctly 3 of 3 times, so the parser was not
changed on a guess.

## Phase 26 — Coaching-loop gaps (2026-12-06; from checking every DESIGNED row of 02-FEATURE-MENU against the code)

59 of the 62 DESIGNED rows were built; two were partial and one was not built by the founder's own choice (an outcome to
close a call is skippable, 2026-08-29). This phase closes the two partial rows, in the plan's own words.

**26a — Ask anyone above you (F16.1).** A rep asking for feedback on a call can pick anyone above them in the reporting
tree — their manager by default, or that manager's manager and so on up. The server walks the tree from the rep's
manager and refuses anyone else (a peer, a report, someone in another company). The person asked gets the bell and sees
the request as theirs in the coaching inbox; the rep's screen names who they asked. With one manager there is no picker.

**26b — Last listened, per rep (F16.5).** The coaching inbox's by-rep table gains a "Last listened" column: when
someone other than the rep last played at least half of one of their calls — the same rule as "calls listened to", so
the two never disagree. A rep replaying their own call does not count. With nothing in the window read, it says "not in
N days" rather than "never".

**26c — Folder usage download (F12.9).** On the company library, a manager can download how many teammates played each
call or clip — the same counts the screen shows, never who, and no customer names (a downloaded file can't be erased).
If the counts couldn't be read, there is no download rather than a file of zeros.

## Gate between phases

- `npm run check` green (typecheck → lint → theme:audit → rls:audit → invariant:audit → tbc → test).
- Every new policy has its allowed and refused test, ported from `tests/sql/rls.test.ts` into the
  repo's own RLS audit or Vitest suite.
- The "Looked at" item done on a real device, at phone width.
