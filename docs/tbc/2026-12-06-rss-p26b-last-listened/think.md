---
started_at: 2026-12-05T23:10:00Z
trigger: Feature-menu reconciliation 2026-12-06: line 70 F16.5 'last listened' per rep was PARTIAL - the coaching inbox showed last feedback per rep, but not when anyone last listened to the rep's calls.
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - Last listened - the coaching inbox shows, per rep, when someone other than the rep last listened to one of their calls

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: feedback.ts lastListenedByRep (pure) + RepCoaching.lastListenedAt; coaching-metrics route passes it; CoachingInbox 'Last listened' column; feedback unit tests + inbox render test; build order 26b; feature menu.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: Close the plan's own PARTIAL row: F16.5 by-rep 'last listened'.
- why-this-problem-exists: A manager sees who is overdue for feedback but not whose calls nobody is hearing; listening is the step before feedback, so a rep with no listens is the earlier warning.
- record-consulted: coaching-metrics already reads the play events and lengths for 'calls listened to' (D8 counted(): at least half of the call). coachingByRep built per-rep rows without listening.
- conflicts-with-framework: NONE.
- ambiguities: 'Listened' uses the same D8 rule as the existing 'calls listened to' count (half the call, plays merged per listener and call) so the two numbers cannot disagree; a rep replaying their own call is not counted [INFERRED from 'coaching' - someone else listening]. Methodology read at read_at.

## FOUR-LAYER
1. build-structure: one pure function over rows the route already reads; no new query, no schema change.
2. operational-effect: the column shows the newest time a counted listen happened, or 'not in N days' for the window read.
3. composition: same counted() verdict as the calls-listened total (single source, §2.2); sort order and overdue unchanged.
4. UI: column after 'Last feedback' with a hover note saying what counts.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-05T23:14:50Z",
    "why_it_governs": "Understand first: read how calls-listened is counted before adding a per-rep view of it.",
    "how_this_build_will_embody_it": "counted() reused."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-05T23:14:50Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at, after started_at."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-05T23:14:50Z",
    "why_it_governs": "Outside view: a manager scanning the team wants 'whose calls is nobody hearing', next to 'who is overdue'.",
    "how_this_build_will_embody_it": "Column beside Last feedback."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-05T23:14:50Z",
    "why_it_governs": "Holistic: totals, overdue ordering, uncoached list and the route's reads unchanged.",
    "how_this_build_will_embody_it": "coachingByRep optional argument."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-05T23:14:50Z",
    "why_it_governs": "Four layers checked; column renders in the by-rep table.",
    "how_this_build_will_embody_it": "Render test."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-05T23:14:50Z",
    "why_it_governs": "Proactive: own-replay case caught and tested; window wording made honest.",
    "how_this_build_will_embody_it": "Findings."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-05T23:14:50Z",
    "why_it_governs": "No external config involved.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-05T23:14:50Z",
    "why_it_governs": "Ground-up: schema, library, routes, screens.",
    "how_this_build_will_embody_it": "Order of the build."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-05T23:14:50Z",
    "why_it_governs": "Consume the verdict: the listen rule is counted() itself, not a copy.",
    "how_this_build_will_embody_it": "lastListenedByRep calls counted()."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-12-05T23:14:50Z",
    "why_it_governs": "The guard replays the appended attempt/result events; nothing is edited.",
    "how_this_build_will_embody_it": "Read of events, no update."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-05T23:14:50Z",
    "why_it_governs": "Erasure deletes recordings; the player must not resurrect one.",
    "how_this_build_will_embody_it": "Signing fails on a deleted object -> null -> no player (tested)."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-05T23:14:50Z",
    "why_it_governs": "No problem surfaced by the System.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-05T23:14:50Z",
    "why_it_governs": "Guide: counts and times, no verdicts or targets.",
    "how_this_build_will_embody_it": "DoorAverages copy."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-05T23:14:50Z",
    "why_it_governs": "Honest: untimed pitches say so; times say where they're measured from; a missing time is '—', never 0.",
    "how_this_build_will_embody_it": "UI copy, averageFieldStats test."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-05T23:14:50Z",
    "why_it_governs": "Measurement: each average states how many pitches it rests on.",
    "how_this_build_will_embody_it": "firstQuestionFrom/pitchStartFrom."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-12-05T23:14:50Z",
    "why_it_governs": "Checklist: founder decision recorded (keep word times).",
    "how_this_build_will_embody_it": "Memory + trigger."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-05T23:14:50Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-05T23:14:50Z",
    "why_it_governs": "Citations require a session read.",
    "how_this_build_will_embody_it": "Every § and A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-05T23:14:50Z",
    "why_it_governs": "The bound is code with a test that fails without it.",
    "how_this_build_will_embody_it": "Mutation check recorded in commands."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-05T23:14:50Z",
    "why_it_governs": "A backfill run only from a local script is not part of the product.",
    "how_this_build_will_embody_it": "Wired into the pitch cron (invariant:audit enforced it)."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-05T23:14:50Z",
    "why_it_governs": "'Verified' means npm run check, named.",
    "how_this_build_will_embody_it": "Ran npm run check before commit."
  },
  {
    "id": "A35",
    "source_file": "ThinkerThinker.md",
    "line_range": "900-919",
    "read_at": "2026-12-05T23:14:50Z",
    "why_it_governs": "Named the reliance: re-reading A39 for this build changed the design (residual → fixed).",
    "how_this_build_will_embody_it": "findings (1)."
  },
  {
    "id": "A39",
    "source_file": "ThinkerThinker.md",
    "line_range": "1026-1041",
    "read_at": "2026-12-05T23:14:50Z",
    "why_it_governs": "Rep/customer comes from the recording's speakers plus the read's one rep pick; no per-line guessing.",
    "how_this_build_will_embody_it": "doorConversation returns null without a named rep (tested)."
  }
]
```
