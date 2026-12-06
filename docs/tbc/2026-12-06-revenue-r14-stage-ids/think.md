---
started_at: 2026-12-06T08:19:37Z
trigger: Revenue menu line 14 PARTIAL: a deal's stage is its text label matched by name, not a stage id.
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - A deal's stage is a stage, not a spelling: renaming a stage keeps its deals in it

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: Migration 0446: stage list entries may carry an id (checked: text, once per list); rss_stage_key(company,label,at) says which stage a label meant in the list current when it was written; rss_stage_label_now gives that stage's name today; view remote_prospect_events_now resolves stage labels; remote_prospects_current.stage_label resolved; rss_deal_signals' stalled clock and the deal.stage_changed webhook compare keys. deal-stages route: GET gives each stage its id (legacy 'name:'+name), POST gives new stages one. Editor sends ids back. Six readers moved to the resolved log; a guard test refuses new raw readers. Tests: route +2, render +1, guard +2, webhook drift test reads the latest definition.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: A23: close PARTIAL rows that need no founder decision.
- why-this-problem-exists: Renaming 'Discovery' to 'Qualify' left every deal saved under 'Discovery' outside the list: off its board column, without its stall limit, split in conversion counts, and a later pick of 'Qualify' recorded a stage change that never happened (history, stalled clock, webhook, agents).
- record-consulted: 0371 kept the stage as its event's label and matched names; 0303's view read the raw label; 0375's signals and 0445's webhook compared raw labels. Production on 2026-12-06 had no stage list and 4 stage events [OBSERVED, read-only count], so no deal had lost its stage yet.
- conflicts-with-framework: NONE.
- ambiguities: Events are not rewritten (§3.1); readers resolve them. A stage saved before 0446 is known by its name, so the first rename after 0446 keeps it [OBSERVED in probe]. A stage removed from the list keeps its written name on its deals (0371's rule). Practice scenarios tagged by stage name (0310) and nightly snapshots keep the name as written: a rename leaves an old tag on the old name [INFERRED: low impact; flagged as follow-up].

## FOUR-LAYER
1. build-structure: one key function in the database decides which stage a label means; every reader consumes its answer through two views.
2. operational-effect: probe on made-up rows (rolled back): after a rename the deal shows the new name with its stage-entered time unchanged; picking the renamed stage again sends no webhook and keeps the clock; a new stage reusing the old name is a real move; a removed stage keeps its name; duplicate ids refused (23514).
3. composition: board columns, stall limits, conversion, field history, account record, tracker context and agents now see the stage by its current name; the stage picker writes current names as before.
4. UI: the editor's note says renaming keeps deals in the stage.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-06T08:19:38Z",
    "why_it_governs": "Understand first: read every place a stage label is read or compared (view, signals, webhook, six readers) before changing any; resolving in the database once avoids six copies of the rule.",
    "how_this_build_will_embody_it": "0303, 0375, 0445, grep of readers."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-06T08:19:38Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at, after started_at."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-06T08:19:38Z",
    "why_it_governs": "Outside view: a manager tidying stage names would not expect their pipeline to empty out; to them a renamed stage is the same stage.",
    "how_this_build_will_embody_it": "why."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-06T08:19:38Z",
    "why_it_governs": "Holistic: every reader of stage labels traced and moved to resolved values; inserts unchanged; event rows unchanged.",
    "how_this_build_will_embody_it": "guard test, probe."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-06T08:19:38Z",
    "why_it_governs": "Traced: manager renames a stage -> board keeps its deals under the new name -> rep picks the renamed stage -> no false move, no webhook, clock kept.",
    "how_this_build_will_embody_it": "probe."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-06T08:19:38Z",
    "why_it_governs": "Thought first about which readers compare stages (stalled clock, webhook, agents, conversion) and found the scenario tags still keyed by name; flagged.",
    "how_this_build_will_embody_it": "findings."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-06T08:19:38Z",
    "why_it_governs": "No outside setting: database and app code only.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-06T08:19:38Z",
    "why_it_governs": "Not an audit build: a data-layer fix resting on the append-only stage list.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-06T08:19:38Z",
    "why_it_governs": "One decision, rss_stage_key, says which stage a label means; the view, signals and webhook consume it; the TS mirror stageId is commented to the SQL and tested.",
    "how_this_build_will_embody_it": "0446, stageIds.ts."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-12-06T08:19:38Z",
    "why_it_governs": "Events and lists stay append-only; nothing is rewritten, readers resolve.",
    "how_this_build_will_embody_it": "0446."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-06T08:19:38Z",
    "why_it_governs": "Stage names and ids are company settings, not customer data; erasure unaffected.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-06T08:19:38Z",
    "why_it_governs": "No problem surfaced by the System.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-06T08:19:38Z",
    "why_it_governs": "Nothing decided for the person: the manager's rename is applied as they meant it.",
    "how_this_build_will_embody_it": "UI."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-06T08:19:38Z",
    "why_it_governs": "Honest history: a rename is not shown as a deal moving, and a removed stage's name is kept as written rather than guessed.",
    "how_this_build_will_embody_it": "probe."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-06T08:19:38Z",
    "why_it_governs": "Measurement improves, verdict: conversion and stalled time no longer split or restart on a rename, so the hard metric counts real moves only.",
    "how_this_build_will_embody_it": "probe."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-12-06T08:19:38Z",
    "why_it_governs": "Checklist run; no founder decision needed: an engineering refactor of an existing row.",
    "how_this_build_will_embody_it": "Same scope pattern."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-06T08:19:38Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-06T08:19:38Z",
    "why_it_governs": "Citations require a session read.",
    "how_this_build_will_embody_it": "Every § and A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-06T08:19:38Z",
    "why_it_governs": "Each rule fails a test when removed: 6 of 6.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-06T08:19:38Z",
    "why_it_governs": "Reachable: the board's Stages editor and every deal on the board.",
    "how_this_build_will_embody_it": "DealBoard.tsx."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-06T08:19:38Z",
    "why_it_governs": "'Verified' means npm run check, named.",
    "how_this_build_will_embody_it": "Ran npm run check before commit."
  },
  {
    "id": "A35",
    "source_file": "ThinkerThinker.md",
    "line_range": "900-919",
    "read_at": "2026-12-06T08:19:38Z",
    "why_it_governs": "Named the reliance: the editor sends each stage's id back on save; without it a rename is a new stage (render test).",
    "how_this_build_will_embody_it": "DealBoard render test."
  },
  {
    "id": "A39",
    "source_file": "ThinkerThinker.md",
    "line_range": "1026-1041",
    "read_at": "2026-12-06T08:19:38Z",
    "why_it_governs": "Not an AI surface change, verdict: stage names reach the AI's record text already resolved; no model call added or changed.",
    "how_this_build_will_embody_it": "dealRecord.ts."
  }
]
```
