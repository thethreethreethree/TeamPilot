---
started_at: 2026-12-08T02:08:41Z
trigger: Found while re-reading rss-p17 (OPEN.md): the adoption routes select no stages and never apply stageAllows, while the scan does (0420).
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - A staged tracker's adoption counts only the calls it listened to

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: adoption.ts: TrackerScope gains stages, AdoptionCall gains stageAtCall, and one listensTo rule (start, dates, call types, stages) feeds computeAdoption and dealAdoption. adoptionRead.ts: optional stagesFor reads each call's deal stage with stagesAtCalls (the preview's read); a failed read returns null. Both adoption routes select stages and pass them. OPEN.md rss-p17 corrected.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: A23 standing goal; residual rss-p17; founder ask to audit after each build.
- why-this-problem-exists: The scan only writes hits for calls at a staged tracker's stages (trackerScan.ts, smartTrackerScan.ts), but adoption divided by every call in the window. A tracker limited to Demo calls would show a share sinking with every Proposal call it never heard: a wrong number a manager would coach on.
- record-consulted: 0420 added keyword_trackers.stages; stageAllows and stagesAtCalls (trackerContext.ts) serve the scan and preview. 2026-11-26 fixed the same class for dates and call types (computeAdoption's trackerAppliesTo). My own OPEN.md update earlier today wrongly said the stage filter was missing.
- conflicts-with-framework: NONE.
- ambiguities: A call whose deal the caller cannot read has no stage, so a staged tracker leaves it out of both the count and the hits; the share is over calls the caller can see, as every other adoption read already is.

## FOUR-LAYER
1. build-structure: one listensTo rule for both adoption functions; one shared stage read with the preview.\n2. operational-effect: a staged tracker's share is said / calls at its stages.\n3. composition: unstaged trackers do no extra read; a failed stage read is a 500, never every stage.\n4. UI: unchanged; the numbers on the existing board and tracker view are now right.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-08T02:08:42Z",
    "why_it_governs": "Read the scan, preview and adoption code before writing; the scan filters by stage and adoption did not.",
    "how_this_build_will_embody_it": "record."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-08T02:08:42Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at and compared byte-for-byte with HEAD."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-08T02:08:42Z",
    "why_it_governs": "Outside view: a manager reads a falling share and coaches reps on a message they were never meant to say on those calls.",
    "how_this_build_will_embody_it": "why."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-08T02:08:42Z",
    "why_it_governs": "Holistic: only staged trackers trigger the stage read; the denominator rule is shared, so board and single view agree.",
    "how_this_build_will_embody_it": "layers."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-08T02:08:42Z",
    "why_it_governs": "Manager flow unchanged: open the board or a tracker, read the share; the number now matches what was listened to.",
    "how_this_build_will_embody_it": "layers."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-08T02:08:42Z",
    "why_it_governs": "Proactive: found while correcting my own residual note, not reported by a user.",
    "how_this_build_will_embody_it": "trigger."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-08T02:08:42Z",
    "why_it_governs": "No external config: 0420 is already applied in production.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-08T02:08:42Z",
    "why_it_governs": "Ground-up: the audit started at the database rules the phone copies.",
    "how_this_build_will_embody_it": "trigger."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-08T02:08:42Z",
    "why_it_governs": "The scan's verdict per call is consumed through the same stageAllows and stage read, not re-derived differently.",
    "how_this_build_will_embody_it": "record."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-12-08T02:08:42Z",
    "why_it_governs": "Read-only change; deal stages are replayed from append-only events.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-08T02:08:42Z",
    "why_it_governs": "Erasure unaffected, verdict: no personal data read or stored.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-08T02:08:42Z",
    "why_it_governs": "Understanding gate unaffected, verdict: no problem surfacing changes.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-08T02:08:42Z",
    "why_it_governs": "Guide-don't-overtake unaffected, verdict: a number for the manager to read.",
    "how_this_build_will_embody_it": "layers."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-08T02:08:42Z",
    "why_it_governs": "Control window unaffected, verdict: no AI is called.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-08T02:08:42Z",
    "why_it_governs": "Measurement: the adoption share now measures what was listened to; no agreement metric added.",
    "how_this_build_will_embody_it": "why."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-12-08T02:08:42Z",
    "why_it_governs": "Checklist run; no founder decision needed for the fix. Ramp time stays a founder definition.",
    "how_this_build_will_embody_it": "remediate."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-08T02:08:42Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-08T02:08:42Z",
    "why_it_governs": "Citations require a session read; this read caught the wrong A39 citation.",
    "how_this_build_will_embody_it": "Every § and A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-08T02:08:42Z",
    "why_it_governs": "Seven mutants on the rule, the read and both routes each failed a test.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-08T02:08:42Z",
    "why_it_governs": "Reachable: these tests run in npm run check and CI.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-08T02:08:42Z",
    "why_it_governs": "'Verified' means the named commands with exit codes.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A35",
    "source_file": "ThinkerThinker.md",
    "line_range": "900-919",
    "read_at": "2026-12-08T02:08:42Z",
    "why_it_governs": "Named the reliance: the stage at a call is the latest stage event at or before its start, as the scan reads it.",
    "how_this_build_will_embody_it": "record."
  },
  {
    "id": "A39",
    "source_file": "ThinkerThinker.md",
    "line_range": "1026-1041",
    "read_at": "2026-12-08T02:08:42Z",
    "why_it_governs": "Not an AI generation surface, verdict: counting only.",
    "how_this_build_will_embody_it": "scope."
  }
]
```
