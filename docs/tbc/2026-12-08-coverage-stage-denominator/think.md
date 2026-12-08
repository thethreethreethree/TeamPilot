---
started_at: 2026-12-08T02:12:08Z
trigger: Adjacent-surface sweep after 3a2f0698: every consumer of trackerAppliesTo checked for the stage term; Team coverage (coverageShare) lacked it.
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - Team coverage: a staged tracker's share is over the calls at its stages

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: coverageShare.ts: trackers carry stages, callInfo carries stageAtCall, and one listens rule (dates, call types, stages) sets both the share's base and its fired count. Coverage route: selects stages; when any tracker has stages, reads each call's deal stage with stagesAtCalls (caller's client) and attaches it; a failed read is a 500.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: A23 standing goal; CLAUDE.md §1.5.2 adjacent-problem search.
- why-this-problem-exists: Same class as 3a2f0698: the scan never listens to a call at another stage, so counting those calls in a staged tracker's base understated its share on the Team coverage page.
- record-consulted: coverageShare.ts got the dates and call-type rule on 2026-11-26 (review), mirroring adoption; the stage term from 0420 was added to neither. Other trackerAppliesTo users: trackerScan and smartTrackerScan apply stageAllows themselves; the smart backfill list (trackers/route.ts) leaves stage filtering to scanSmartTrackers.
- conflicts-with-framework: NONE.
- ambiguities: The smart-tracker backfill picks its recent calls before the stage filter, so a staged smart tracker may backfill fewer in-stage calls than the cap. Correct, only less complete; recorded as a finding, not changed.

## FOUR-LAYER
1. build-structure: one listens rule inside coverageShare; the same stage read as adoption and the preview.\n2. operational-effect: share = fired calls at its stages / calls at its stages.\n3. composition: no extra read without a staged tracker; failure is loud.\n4. UI: unchanged; the existing 'of N calls' now names the right N.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-08T02:12:09Z",
    "why_it_governs": "Read the scan, preview and adoption code before writing; the scan filters by stage and adoption did not.",
    "how_this_build_will_embody_it": "record."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-08T02:12:09Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at and compared byte-for-byte with HEAD."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-08T02:12:09Z",
    "why_it_governs": "Outside view: a manager reads a falling share and coaches reps on a message they were never meant to say on those calls.",
    "how_this_build_will_embody_it": "why."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-08T02:12:09Z",
    "why_it_governs": "Holistic: only staged trackers trigger the stage read; the denominator rule is shared, so board and single view agree.",
    "how_this_build_will_embody_it": "layers."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-08T02:12:09Z",
    "why_it_governs": "Manager flow unchanged: open Team coverage, read each tracker's share; the base now matches what was listened to.",
    "how_this_build_will_embody_it": "layers."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-08T02:12:09Z",
    "why_it_governs": "Proactive: swept every trackerAppliesTo consumer after the adoption fix and found this one.",
    "how_this_build_will_embody_it": "trigger."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-08T02:12:09Z",
    "why_it_governs": "No external config: 0420 is already applied in production.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-08T02:12:09Z",
    "why_it_governs": "Ground-up: the audit started at the database rules the phone copies.",
    "how_this_build_will_embody_it": "trigger."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-08T02:12:09Z",
    "why_it_governs": "The scan's verdict per call is consumed through the same stageAllows and stage read, not re-derived differently.",
    "how_this_build_will_embody_it": "record."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-12-08T02:12:09Z",
    "why_it_governs": "Read-only change; deal stages are replayed from append-only events.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-08T02:12:09Z",
    "why_it_governs": "Erasure unaffected, verdict: no personal data read or stored.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-08T02:12:09Z",
    "why_it_governs": "Understanding gate unaffected, verdict: no problem surfacing changes.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-08T02:12:09Z",
    "why_it_governs": "Guide-don't-overtake unaffected, verdict: a number for the manager to read.",
    "how_this_build_will_embody_it": "layers."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-08T02:12:09Z",
    "why_it_governs": "Control window unaffected, verdict: no AI is called.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-08T02:12:09Z",
    "why_it_governs": "Measurement: the adoption share now measures what was listened to; no agreement metric added.",
    "how_this_build_will_embody_it": "why."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-12-08T02:12:09Z",
    "why_it_governs": "Checklist run; no founder decision needed for the fix. Ramp time stays a founder definition.",
    "how_this_build_will_embody_it": "remediate."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-08T02:12:09Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-08T02:12:09Z",
    "why_it_governs": "Citations require a session read; this read caught the wrong A39 citation.",
    "how_this_build_will_embody_it": "Every § and A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-08T02:12:09Z",
    "why_it_governs": "Six mutants on the rule and the route each failed a test.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-08T02:12:09Z",
    "why_it_governs": "Reachable: these tests run in npm run check and CI.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-08T02:12:09Z",
    "why_it_governs": "'Verified' means the named commands with exit codes.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A35",
    "source_file": "ThinkerThinker.md",
    "line_range": "900-919",
    "read_at": "2026-12-08T02:12:09Z",
    "why_it_governs": "Named the reliance: the stage at a call is the latest stage event at or before its start, as the scan reads it.",
    "how_this_build_will_embody_it": "record."
  },
  {
    "id": "A39",
    "source_file": "ThinkerThinker.md",
    "line_range": "1026-1041",
    "read_at": "2026-12-08T02:12:09Z",
    "why_it_governs": "Not an AI generation surface, verdict: counting only.",
    "how_this_build_will_embody_it": "scope."
  }
]
```
