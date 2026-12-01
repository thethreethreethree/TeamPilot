# Pre-Zoom audit — everything built 2026-11-30 → 12-01 (§1.7)

Founder picker 2026-12-01 "Pre-Zoom polish": stop adding; a ground-up audit and polish pass over the week so the Zoom
test with a rep runs clean. Flags, fixes, nothing new. Scope: everything after the last audit (bbe45fc4) — migrations
0407–0422, revenue phases 12–13, RSS phases 14–18, and both founder-edit batches (Macro Mode ON edits, Macro Mode Off).
Each phase already had an independent review and its fixes; this audit reads the layers they share. Outside view (§1.3).

## Layer 0 — Environment and deploy (§1.5.3)
- ✅ [OBSERVED] Production serves the newest routes: `/api/coach/remote/objections` answers 401 signed out (not 404);
  `/dashboard/remote-sales/recordings` redirects to sign-in.
- ✅ [OBSERVED] 0422 applied; verify:live 35/35 after it; probe (rolled back): the index is unique, a duplicate objection
  is refused with 23505, another type on the same line is allowed.
- 🟨 Founder steps unchanged: D11 (EXTERNAL_SHARING_ENABLED unset), the sandbox email — OPEN.md.

## Layer 1 — Schema, append-only, erasure (§3.1, §3.1.1)
- ✅ [OBSERVED] Every table 0407–0422 adds is append-only or a settings table on the rls-audit allowlist; the derived
  live check covers their rules (verify:live "every append-only rule a migration created is still live").
- ✅ [OBSERVED] No new table stores customer words except account briefs, erased with their calls (0409). Objections
  store a type, a line number and yes/no only.
- ✅ [OBSERVED] Sharing a call with a colleague: the bell notice's customer label is scrubbed by call on erasure (0317);
  the share note is the sharer's own text, the documented 0336 exclusion (erasureCoverage).

## Layer 2 — Single-source decisions (§2.2)
- ✅ [OBSERVED] Hidden and private calls: every reader built this week reads calls through the caller's client (the row
  rule drops a hidden call) or is on HIDE_ROUTE_ALLOWLIST with its reason; the objection tracker reads objections only
  for calls that read returned.
- ✅ Objection counts: one summary function for the team, each rep and the examples.

## Layer 3 — AI (§3.4, §3.5)
- ✅ [OBSERVED] The objection read is charged to its company under its own label (rss_objections → "Objection tracker").
  It is controlExempt like the other read-only analysis engines: it writes facts, gives the rep no guidance.
- 🟨 [INFERRED] "Handled" is the model's reading; nobody has checked a sample against the calls yet (OPEN.md).

## Layer 4 — The rep's Zoom path (§1.5.1 layer 3)
Traced in code: Today → Start session (Online video) → the call page → finish and name it → the call's feedback.
- ✅ [OBSERVED] Start session opens `/dashboard/remote-sales/calls/<id>`; no link anywhere still points at the bare
  Calls page (which only starts a call now and sends Macro Mode to Today).
- ✅ [OBSERVED] "Start Knocking" is gone from phone/video (M2's Start session replaced it); it remains on the door screen.
- 🟨 [OBSERVED] After a call ends in Macro Mode, the only link out is "Back to recordings"; the next call starts from
  Today. Left as the founder specified ("That's it. Nothing else"); flagged.
- 🟨 Layouts not yet seen by eye in a signed-in browser — the Zoom test is the first look.

## Layer 4b — Independent review of the rep's Zoom path (2026-12-01)
A fresh reviewer, given the code and not this audit's conclusions, traced Start session → live → Stop → finalize →
the finished page. Each finding was re-traced in code before acting.
- 🟥→✅ [OBSERVED] **A false "didn't capture" on every normal Stop.** /finalize answers only after the engines and the
  pitch score (often a minute); until then the panel showed "Live transcription didn't capture this call" and a
  Recover button. Now: "Saving your call and writing its review" while it runs (2e4c9c95; a render test fails with
  the guard removed).
- 🟥→✅ [OBSERVED] **Calls past ~25-30 minutes never finalized.** A keepalive body over 64 KB is refused by the
  browser even with the tab open; keepalive is now used only when it fits (2e4c9c95). No unit test (OPEN.md).
- 🟨→✅ [OBSERVED] **The words in progress at Stop were dropped.** On phone/video each side's partial becomes a final
  line (e2952973). In person left open: one mic, speaker unknown.
- 🟨→✅ [OBSERVED] **Recover could pay for a transcription the label step refuses.** One shared rule
  (hasCanonicalTranscript) now guards re-transcribe and upload before they pay.
- 🟨 [INFERRED] **Speaker echo.** Through laptop speakers the rep's mic hears the prospect; their words would be saved
  twice. The start hint now says to wear headphones; nothing detects it.
- ✅ Also from this audit: objection and smart-tracker reads run beside the coaching (15976997) and on the
  non-reasoning model (c5be78ee), the class that left long-call answers empty in July and August.
- Ruled out by the reviewer: sequence collisions between the two sides, speaker mislabels at finalize.

## Layer 4c — Independent review of the manager's view of a just-finished call (2026-12-01)
- 🟥→✅ [OBSERVED] **The call stayed "in progress" until its rep named it** (6 h if they never did): no player,
  comments or chips for the manager, missing from the objection tracker. A phone/video call now ends when its
  finalize arrives; the naming step is then a rename (no second lifecycle event). Door sessions still end at naming.
- 🟥→✅ [OBSERVED] **A manager could be trapped** in the naming box after pressing End session on a rep's live call
  (rename is owner-only, the box has no close). End session is now the rep's alone.
- 🟥→✅ [OBSERVED] **The page never refreshed** while a call was live or processing. For anyone but the call's rep, the
  stage chips keep checking (15 s live, 10 s processing) and the page reloads when the stage moves.
- 🟨→✅ [OBSERVED] **Macro Coaching spoke to the manager as the rep** and offered "Prepare my coaching" (a paid run). A
  manager now sees neutral wording and no button.
- 🟨→✅ [INFERRED→OBSERVED] **The unscored backlog could score a call its finalize was still scoring** (no one-score-per-
  call key) — made likelier by ending calls at finalize. Calls ended in the last 10 minutes are left out.

## Layer 4d — Before the call, and after it (2026-12-01; founder picker "Run the Zoom test": fixes only)
- ✅ Today and the Pipeline board (independent review, five findings, all fixed in c6fbfeec): a failed pipeline read
  said "No call booked yet"; a manager's New prospect vanished into their own pipeline; a Board row opened from "All"
  narrowed the board; a closed deal opened by link in Macro Mode opened nothing; a day-one board blamed the filters.
- ✅ Team feedback video (EVIDENCE.md, 13 frames; 954c152b): "Start Coaching"; the Yesterday card folded into
  Yesterday's Metrics (founder picker); the Macro Mode switch in the header on every page.
- ✅ Objection tracker (independent review, f414022d): a real Try again; "being read now" instead of "read already";
  reps aren't promised an automatic catch-up.
- 🟨 Tracker dates read as UTC midnight — the company's time zone is the answer on record; 0 trackers in production, so
  deferred until the first dated one (OPEN.md).
- ✅ [OBSERVED] Production serves 2d7fa1e (the latest commit) — /api/health.

## Records
- 🟥→✅ FIXED: OPEN.md stopped at revenue phase 13. Residuals from RSS phases 14–18 and both founder-edit batches lived
  only in their build records. Copied in (15 lines; one closed: Start Knocking).

## Open flags
| # | severity | flag | where |
|---|---|---|---|
| Z1 | ✅ FIXED | residuals since phase 14 missing from OPEN.md | OPEN.md |
| Z2 | 🟨 open | Macro finished-call page has no way to the next call but via Recordings | OPEN.md |
| Z3 | 🟨 open | layouts not seen by eye | OPEN.md |
| Z4 | 🟨 open | objection "handled" unchecked against a sample | OPEN.md |
| Z5 | 🟨 founder | D11 sharing, sandbox email, privacy page provider wording | OPEN.md |
| Z6 | ✅ FIXED | false "didn't capture" after Stop; long calls never finalized | 2e4c9c95 |
| Z7 | ✅ FIXED | last words dropped at Stop (phone/video) | e2952973 |
| Z8 | ✅ FIXED | paid re-transcription over an existing transcript | shared rule |
| Z9 | 🟨 open | speaker echo — hint only, no detection | OPEN.md |
| Z10 | ✅ FIXED | manager's view: call stuck "in progress", End-session trap, no refresh, rep-voiced Coaching, double score | 81abb5f8 |
| Z11 | ✅ FIXED | Today/Pipeline: false "nothing booked", lost manager adds, "All" narrowing, dead links, day-one board | c6fbfeec |
| Z12 | ✅ DONE | team video: Start Coaching, Yesterday folded, Macro switch on every page | 954c152b |
| Z13 | ✅ FIXED | objection tracker: retry, in-flight message, honest rep wording | f414022d |
| Z14 | 🟨 open | dated trackers in UTC (0 trackers today) | OPEN.md |

Not opened: none of the founder's private reference folders or PDFs. No image, icon or graphic asset.
