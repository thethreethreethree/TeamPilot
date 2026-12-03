# Door-to-door health check — 2026-12-03

Founder question (2026-12-03): "is our regular sales coach system for door to door working soundly?"; picker
"Diagnose & fix door". Production read-only probes (counts only, rolled-back transaction, lock/idle timeouts).

## Answer

**DoorLog — the door system reps use — is working.** [OBSERVED]

| Month | Pitches recorded | Complete | Failed | Transcribed | Analysed |
|---|---|---|---|---|---|
| 2026-08 | 77 | 63 | 14 | 67 | 63 |
| 2026-09 | 45 | 37 | 8 | 37 | 28 |
| 2026-10 | 24 | 24 | 0 | 24 | 33 (re-reads) |
| 2026-11 | 2 | 2 | 0 | 2 | 2 |

- Every pitch since 2026-10-01 (26) has a transcript and an analysis. None is stuck (no pitch unfinished for over an hour).
- Last failure: 2026-09-22. September's 8 failures are all "No speech was detected in this recording." on recordings of
  11 s or less — correctly refused, not a fault.
- August's failures were the speech-to-text rejecting audio (7), no audio captured (3), and a missing company setup
  (4). All of those were fixed in late August (iOS capture and company-setup fixes); none has recurred since.
- Door knocks logged: Aug 472, Sep 761, Oct 92, Nov 84 (last 2026-11-04). Last 30 days: 71 knocks, 1 pitch.
  [INFERRED] The drop is the team knocking less or not recording pitches, not a system failure: every pitch that was
  recorded was processed.

## The narrower problem: live Sales Coach sessions at the door

Separate from DoorLog, a rep can run a live Sales Coach session in person (`coaching_sessions.context = 'in_person'`).
[OBSERVED]

- 363 such sessions in all; the last was 2026-09-27. None since.
- The last one with any line credited to the rep was 2026-08-26. All 16 September sessions came back without a live
  transcript; their words were rebuilt from the saved recording, and every rebuilt line is speaker `unknown` (403
  lines, 9 sessions).
- By the founder's 2026-09-10 decision ("save unlabelled, then ask", `transcriptRecovery.ts`), a rebuilt transcript
  with no confident speaker match waits for the rep to say which voice is theirs. Automatic voice matching on rebuilt
  calls was switched off on 2026-09-09 because a wrong match put the customer's words under the rep's score
  (`d25882fb`). None of the 9 was labelled, so none was scored.
- The 52 rubric scores (`pitch_scores`) written in September are all for August sessions.

[INFERRED] This path was replaced in use by DoorLog: door pitches since October go through DoorLog and are analysed. The
9 unlabelled sessions behave as designed. No code change is made here: fixing their attribution would mean switching
voice matching back on, which the founder switched off for a measured reason.

## Open

- Why the live in-person sessions of late August–September lost their live transcript is not proven. It is moot while
  nobody uses the path. If door reps go back to live sessions, one real test session on a phone is the proof.
- Low door activity since October is a usage question for the founder, not a defect.
