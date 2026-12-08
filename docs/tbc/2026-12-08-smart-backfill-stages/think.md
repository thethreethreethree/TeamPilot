---
started_at: 2026-12-08T02:17:19Z
trigger: Finding recorded in docs/tbc/2026-12-08-coverage-stage-denominator: the smart backfill picks calls before the stage filter.
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - A staged smart tracker reads back only calls at its stages

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: trackers/route.ts queueSmartBackfill takes the tracker's stages (on create from scopeColumns, on Go live from the published row) and, when set, cuts its list to calls whose deal was at those stages (stagesAtCalls with the admin client, as the scan reads them) before taking the first 10. A failed stage read keeps the list.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: A23 standing goal; finding from the previous build.
- why-this-problem-exists: scanSmartTrackers skips a call at another stage, so those calls took backfill places without being read, and the 'reading back N calls' count overstated the AI reads.
- record-consulted: Backfill (0329) list: recent finished sales calls in the manager's tree, filtered by dates and call types (0344, 0361), cap SMART_BACKFILL_CALLS=10 from 40 read. scanSmartTrackers applies stageAllows per call (smartTrackerScan.ts:46-47).
- conflicts-with-framework: NONE.
- ambiguities: On a failed stage read the list is kept rather than refused: the tracker is already saved, and the scan's own stage check still prevents a wrong read; the count may then overstate, as before. The 40-call pre-read is unchanged, so a stage seen rarely may still backfill fewer than 10.

## FOUR-LAYER
1. build-structure: one optional parameter; the scan's stage read reused.\n2. operational-effect: the backfill reads up to 10 calls the tracker actually listens to.\n3. composition: unstaged trackers do no extra read; the save never fails on the stage read.\n4. UI: the existing 'reading back N calls' is now accurate.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-08T02:17:20Z",
    "why_it_governs": "Read the scan, preview and adoption code before writing; the scan filters by stage and adoption did not.",
    "how_this_build_will_embody_it": "record."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-08T02:17:20Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at and compared byte-for-byte with HEAD."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-08T02:17:20Z",
    "why_it_governs": "Outside view: a manager reads a falling share and coaches reps on a message they were never meant to say on those calls.",
    "how_this_build_will_embody_it": "why."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-08T02:17:20Z",
    "why_it_governs": "Holistic: only staged trackers trigger the stage read; the denominator rule is shared, so board and single view agree.",
    "how_this_build_will_embody_it": "layers."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-08T02:17:20Z",
    "why_it_governs": "Manager flow: save or put a smart tracker live, see 'reading back N calls'; N is now the calls it will read.",
    "how_this_build_will_embody_it": "layers."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-08T02:17:20Z",
    "why_it_governs": "Followed up the finding the previous build recorded instead of leaving it.",
    "how_this_build_will_embody_it": "trigger."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-08T02:17:20Z",
    "why_it_governs": "No external config: 0420 is already applied in production.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-08T02:17:20Z",
    "why_it_governs": "Ground-up: the audit started at the database rules the phone copies.",
    "how_this_build_will_embody_it": "trigger."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-08T02:17:20Z",
    "why_it_governs": "The scan's verdict per call is consumed through the same stageAllows and stage read, not re-derived differently.",
    "how_this_build_will_embody_it": "record."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-12-08T02:17:20Z",
    "why_it_governs": "Read-only change; deal stages are replayed from append-only events.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-08T02:17:20Z",
    "why_it_governs": "Erasure unaffected, verdict: no personal data read or stored.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-08T02:17:20Z",
    "why_it_governs": "Understanding gate unaffected, verdict: no problem surfacing changes.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-08T02:17:20Z",
    "why_it_governs": "Guide-don't-overtake unaffected, verdict: a number for the manager to read.",
    "how_this_build_will_embody_it": "layers."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-08T02:17:20Z",
    "why_it_governs": "Control window unaffected, verdict: no AI is called.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-08T02:17:20Z",
    "why_it_governs": "Measurement: the adoption share now measures what was listened to; no agreement metric added.",
    "how_this_build_will_embody_it": "why."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-12-08T02:17:20Z",
    "why_it_governs": "Checklist run; no founder decision needed for the fix. Ramp time stays a founder definition.",
    "how_this_build_will_embody_it": "remediate."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-08T02:17:20Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-08T02:17:20Z",
    "why_it_governs": "Citations require a session read; this read caught the wrong A39 citation.",
    "how_this_build_will_embody_it": "Every § and A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-08T02:17:20Z",
    "why_it_governs": "Five mutants each failed a test.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-08T02:17:20Z",
    "why_it_governs": "Reachable: these tests run in npm run check and CI.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-08T02:17:20Z",
    "why_it_governs": "'Verified' means the named commands with exit codes.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A35",
    "source_file": "ThinkerThinker.md",
    "line_range": "900-919",
    "read_at": "2026-12-08T02:17:20Z",
    "why_it_governs": "Named the reliance: the stage at a call is the latest stage event at or before its start, as the scan reads it.",
    "how_this_build_will_embody_it": "record."
  },
  {
    "id": "A39",
    "source_file": "ThinkerThinker.md",
    "line_range": "1026-1041",
    "read_at": "2026-12-08T02:17:20Z",
    "why_it_governs": "AI surface: it changes which calls the smart reader is given, not the prompt or the output; fewer wasted reads.",
    "how_this_build_will_embody_it": "why."
  }
]
```
