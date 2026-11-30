---
started_at: 2026-11-30T03:00:00Z
trigger: Founder picker "Call handling gaps (Recommended)" (RSS plan Phase 15a; Gong F5.9).
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - Calls not processed, and why

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: skippedCalls.ts; GET /api/coach/remote/skipped-calls; SkippedCalls on Remote Sales → Coaching; plan Phase 15.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: a company-wide report of calls skipped or failed in processing, with the reason (F5.9).
- why-this-problem-exists: session_failures (0275) recorded the reason per call and the call page's stage chip showed it, but nothing listed them across the team, so a failing capture went unnoticed until someone opened each call.
- record-consulted: 0275 session_failures, state.ts FAILURE_REASONS/FAILURE_LABEL, stage.ts remoteStage, the stage route, failures.ts writer, the Coaching page, gap scan F5.9.
- conflicts-with-framework: NONE.
- ambiguities: NONE.

## FOUR-LAYER
1. build-structure: no new table; one pure function over existing rows.
2. operational-effect: a manager sees every call that wasn't processed, with its reason.
3. synergetic-comp: beside the unscored backlog on Coaching, following the team picker; each row opens the call.
4. surface: counts per reason, then the calls.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-11-30T03:01:00Z",
    "why_it_governs": "Understand first: the reasons were already recorded per call; what was missing was a team-wide view.",
    "how_this_build_will_embody_it": "No new storage; a report over session_failures."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-11-30T03:01:00Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at, after started_at."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-11-30T03:01:00Z",
    "why_it_governs": "Outside view: a manager who never opens a failed call never learns the capture is broken.",
    "how_this_build_will_embody_it": "The list is on the Coaching page they already use."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-11-30T03:01:00Z",
    "why_it_governs": "Holistic: whether a failed call still counts is the stage chip's rule; a second rule would let the list and the call page disagree.",
    "how_this_build_will_embody_it": "remoteStage decides."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-11-30T03:01:00Z",
    "why_it_governs": "Four layers: read-only report; correct reasons; beside the unscored backlog with the team picker; counts then calls.",
    "how_this_build_will_embody_it": "SkippedCalls."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-11-30T03:01:00Z",
    "why_it_governs": "Proactive: a retry that later scored the call would otherwise leave a stale entry.",
    "how_this_build_will_embody_it": "Scored calls dropped."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-11-30T03:01:00Z",
    "why_it_governs": "External config: none; no migration or setting.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-11-30T03:01:00Z",
    "why_it_governs": "The gap scan named F5.9 PARTIAL.",
    "how_this_build_will_embody_it": "Row moves to built."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-11-30T03:01:00Z",
    "why_it_governs": "Single source: reason wording from FAILURE_LABEL; still-failing from remoteStage.",
    "how_this_build_will_embody_it": "Both imported."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-11-30T03:01:00Z",
    "why_it_governs": "Append-only: the report only reads session_failures (append-only, 0275) and writes nothing, so the record of each failure stays intact.",
    "how_this_build_will_embody_it": "No writes."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-11-30T03:01:00Z",
    "why_it_governs": "Erasure: the report shows the call's label, which erasure already clears at its source.",
    "how_this_build_will_embody_it": "Read from coaching_sessions."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-11-30T03:01:00Z",
    "why_it_governs": "The Understanding Gate governs surfaced problems; this build surfaces none, so no signal threshold applies.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-11-30T03:01:00Z",
    "why_it_governs": "Guide, don't overtake: the report shows; the manager decides what to do.",
    "how_this_build_will_embody_it": "No action taken by the system."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-11-30T03:01:00Z",
    "why_it_governs": "No claim the system can't back: a failed load says it failed, never 'every call was processed'.",
    "how_this_build_will_embody_it": "Error state."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-11-30T03:01:00Z",
    "why_it_governs": "Measurement: on-purpose skips (not a sales call, too little speech) are marked apart from failures.",
    "how_this_build_will_embody_it": "kind not_scored."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-11-30T03:01:00Z",
    "why_it_governs": "Checklist: built from the founder's picker choice, written into the plan first.",
    "how_this_build_will_embody_it": "07-BUILD-ORDER and 02-FEATURE-MENU rows."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-11-30T03:01:00Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-11-30T03:01:00Z",
    "why_it_governs": "Citations require a session read.",
    "how_this_build_will_embody_it": "Every §/A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-11-30T03:01:00Z",
    "why_it_governs": "A lesson sits in a gate: visibility is the database's policy, read through the caller's client.",
    "how_this_build_will_embody_it": "Caller-scoped reads."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-11-30T03:01:00Z",
    "why_it_governs": "Schema-complete is not built: the rows existed; now there's a screen.",
    "how_this_build_will_embody_it": "SkippedCalls on Coaching."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-11-30T03:01:00Z",
    "why_it_governs": "Verified means the canonical command ran.",
    "how_this_build_will_embody_it": "npm run check, exit code read, before the commit."
  }
]
```
