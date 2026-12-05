---
started_at: 2026-12-05T22:33:00Z
trigger: Proactive (§1.5.2): the pitch cron fires every minute and one backfill run (2 transcriptions + 2 reads) can run longer, so two runs could pick the same pitch and pay for it twice.
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - Door stats backfill - a run stands down while another is still working

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: statsBackfill.ts (BACKFILL_RUN_WINDOW_MS, backfillRunInProgress, early return in backfillDueStats); 2 tests; build order 25h.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: Keep the pay-once promise of 25g true when cron runs overlap.
- why-this-problem-exists: 25g's due list replays the event log, but two runs that read the log before either writes its attempt both see the pitch as due. maxDuration is 300s and the cron period is 60s.
- record-consulted: Production probe (read-only, counts): 6 attempts, 6 results, 0 pitches attempted more than once so far - the overlap had not happened yet; the window is open each time a run exceeds 60s.
- conflicts-with-framework: NONE.
- ambiguities: A run killed mid-pitch leaves an attempt with no result; the guard then waits out the 5-minute window (at most 5 idle minutes), after which the pitch's second try is allowed by BACKFILL_MAX_ATTEMPTS. Two runs starting in the same instant can still both pass the check [INFERRED rare: cron starts are 60s apart]. Methodology read at read_at.

## FOUR-LAYER
1. build-structure: one pure function plus one bounded read (100 rows of the last 5 minutes); no schema change.
2. operational-effect: overlapping runs no longer double-pay a pitch.
3. composition: live pitches are untouched (the backfill only runs when none waits); the backfill slows by at most one cron tick.
4. UI: none.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-05T22:37:00Z",
    "why_it_governs": "Understand first: measured the stored recordings before building.",
    "how_this_build_will_embody_it": "Read-only probe, counts only."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-05T22:37:00Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at, after started_at."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-05T22:37:00Z",
    "why_it_governs": "Outside view: a manager wants to know when the rep asked and whether they closed, not a score.",
    "how_this_build_will_embody_it": "Tiles + averages."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-05T22:37:00Z",
    "why_it_governs": "Holistic: transcript text, redaction, scores, role play and retries unchanged; callers of transcribeSpeech unchanged.",
    "how_this_build_will_embody_it": "transcribeSpeech wraps the timed call."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-05T22:37:00Z",
    "why_it_governs": "Four layers checked; 'At the door' shows on the pitch page at phone width.",
    "how_this_build_will_embody_it": "PitchDetail."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-05T22:37:00Z",
    "why_it_governs": "Proactive: found the glued-words gap and the A39 attribution limit.",
    "how_this_build_will_embody_it": "Findings, R1."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-05T22:37:00Z",
    "why_it_governs": "Fail loud, not silent, on what the code can't control (browser codecs, link expiry).",
    "how_this_build_will_embody_it": "Visible message on the page."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-05T22:37:00Z",
    "why_it_governs": "Ground-up: schema, library, routes, screens.",
    "how_this_build_will_embody_it": "Order of the build."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-05T22:37:00Z",
    "why_it_governs": "Access is decided once, by the row policy on pitches.",
    "how_this_build_will_embody_it": "The route signs only after the RLS-scoped read returned the row; no second ownership check is re-derived."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-12-05T22:37:00Z",
    "why_it_governs": "The guard replays the appended attempt/result events; nothing is edited.",
    "how_this_build_will_embody_it": "Read of events, no update."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-05T22:37:00Z",
    "why_it_governs": "Erasure deletes recordings; the player must not resurrect one.",
    "how_this_build_will_embody_it": "Signing fails on a deleted object -> null -> no player (tested)."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-05T22:37:00Z",
    "why_it_governs": "No problem surfaced by the System.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-05T22:37:00Z",
    "why_it_governs": "Guide: counts and times, no verdicts or targets.",
    "how_this_build_will_embody_it": "DoorAverages copy."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-05T22:37:00Z",
    "why_it_governs": "Honest: untimed pitches say so; times say where they're measured from; a missing time is '—', never 0.",
    "how_this_build_will_embody_it": "UI copy, averageFieldStats test."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-05T22:37:00Z",
    "why_it_governs": "Measurement: each average states how many pitches it rests on.",
    "how_this_build_will_embody_it": "firstQuestionFrom/pitchStartFrom."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-12-05T22:37:00Z",
    "why_it_governs": "Checklist: founder decision recorded (keep word times).",
    "how_this_build_will_embody_it": "Memory + trigger."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-05T22:37:00Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-05T22:37:00Z",
    "why_it_governs": "Citations require a session read.",
    "how_this_build_will_embody_it": "Every § and A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-05T22:37:00Z",
    "why_it_governs": "The overlap rule is code with a test, not a promise.",
    "how_this_build_will_embody_it": "backfillRunInProgress allowed + refused tests."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-05T22:37:00Z",
    "why_it_governs": "A backfill run only from a local script is not part of the product.",
    "how_this_build_will_embody_it": "Wired into the pitch cron (invariant:audit enforced it)."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-05T22:37:00Z",
    "why_it_governs": "'Verified' means npm run check, named.",
    "how_this_build_will_embody_it": "Ran npm run check before commit."
  },
  {
    "id": "A35",
    "source_file": "ThinkerThinker.md",
    "line_range": "900-919",
    "read_at": "2026-12-05T22:37:00Z",
    "why_it_governs": "Named the reliance: re-reading A39 for this build changed the design (residual → fixed).",
    "how_this_build_will_embody_it": "findings (1)."
  },
  {
    "id": "A39",
    "source_file": "ThinkerThinker.md",
    "line_range": "1026-1041",
    "read_at": "2026-12-05T22:37:00Z",
    "why_it_governs": "Rep/customer comes from the recording's speakers plus the read's one rep pick; no per-line guessing.",
    "how_this_build_will_embody_it": "doorConversation returns null without a named rep (tested)."
  }
]
```
