---
started_at: 2026-11-30T01:40:00Z
trigger: Independent review of revenue phase 13 (13a-13c); confirmed findings fixed.
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - Phase 13 review fixes

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: 0414 (strict forecast-category check); daily.ts snapshot clamps + row-by-row skip; macroMode real dates; forecast GET co-owned categories; latestCategories tie-break; StageConversion key/notice; stageConversion ordering; CSV pace gap.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: fix what the phase 13 review confirmed.
- why-this-problem-exists: (1) 0412's `->> in (...)` is NULL when a key is missing, and a CHECK passes NULL; (2) 0413's columns carry limits snapshotRows never applied, and a 23514/22008 in one row failed the night's insert for the whole company; (3) the board counts a co-owner's share, but categories were read only through RLS, which hides deals outside the co-owner's tree; (4) ties and first-seen order depended on read order.
- record-consulted: 0412, 0413, daily.ts, forecast route, dealSplits.ts, the review notes.
- conflicts-with-framework: NONE.
- ambiguities: NONE.

## FOUR-LAYER
1. build-structure: one strict CHECK; clamps beside the writer; one helper for co-owned reads.
2. operational-effect: bad values refused or stored as unknown; one bad row no longer stops a night.
3. synergetic-comp: co-owners' board matches what they're credited with; the conversion table follows stage moves.
4. surface: a notice past 3,000 deals.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-11-30T01:41:00Z",
    "why_it_governs": "Understand first: the review named the exact failure of each defect (a NULL that passes a CHECK, one bad row failing the night's batch, co-owned deals with no category, ties decided by read order).",
    "how_this_build_will_embody_it": "Each fix targets the named cause; each has a test or probe that fails without it."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-11-30T01:41:00Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at, after started_at."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "58-62",
    "read_at": "2026-11-30T01:41:00Z",
    "why_it_governs": "Outside view: the review read phase 13 as someone else's code.",
    "how_this_build_will_embody_it": "Every confirmed finding fixed, not argued with."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-11-30T01:41:00Z",
    "why_it_governs": "Holistic: the date check in eventValue is shared by every deal date write, so tightening it also keeps the nightly column from ever meeting an impossible date.",
    "how_this_build_will_embody_it": "One realDate check used by close_date and next_call."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-11-30T01:41:00Z",
    "why_it_governs": "Layer 2: co-owners saw no category on deals they co-own though the board counts their share; layer 3: the conversion table didn't refresh when a deal moved stage.",
    "how_this_build_will_embody_it": "Co-owned categories read; the table's key carries stage and status."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-11-30T01:41:00Z",
    "why_it_governs": "Proactive: the CSV wrote a pace gap after the quarter ended, which the board itself hides.",
    "how_this_build_will_embody_it": "The CSV follows the board's rule (dayOf < days)."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-11-30T01:41:00Z",
    "why_it_governs": "No outside setting is involved.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-11-30T01:41:00Z",
    "why_it_governs": "The review is a layer of audit over phase 13.",
    "how_this_build_will_embody_it": "Its findings are recorded in check.md."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-11-30T01:41:00Z",
    "why_it_governs": "Single source: the snapshot clamps to 0413's limits, written beside the migration's values; the co-owned deal ids come from rss_co_owned_deals, the same source the POST uses.",
    "how_this_build_will_embody_it": "coOwnedDealIds reused; no second definition of co-ownership."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-11-30T01:41:00Z",
    "why_it_governs": "Append-only: 0414 changes a CHECK only; no rows edited. Zero category rows exist live, so nothing is invalidated.",
    "how_this_build_will_embody_it": "Probe counted 0 rows; the constraint validated on apply."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-11-30T01:41:00Z",
    "why_it_governs": "Erasure: the category value stays fixed-list only — 0414 closes the gap where a partial value slipped by.",
    "how_this_build_will_embody_it": "No free text possible in the value."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-11-30T01:41:00Z",
    "why_it_governs": "No problem is surfaced by these fixes.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-11-30T01:41:00Z",
    "why_it_governs": "Nothing decides for the user; the category stays the rep's or manager's choice.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-11-30T01:41:00Z",
    "why_it_governs": "No claim the system can't back: an amount or date the column can't hold is stored as unknown, never guessed; past 3,000 deals the table says it counted only the first 3,000.",
    "how_this_build_will_embody_it": "snap* return null; the capped notice."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-11-30T01:41:00Z",
    "why_it_governs": "Measurement: conversion order comes from the earliest stage reach, not read order, so the table reads the same every load.",
    "how_this_build_will_embody_it": "Min-time ordering, tested."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-11-30T01:41:00Z",
    "why_it_governs": "Checklist: no decision; these are review fixes from the founder's 'Forecast depth' pick.",
    "how_this_build_will_embody_it": "No picker."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-11-30T01:41:00Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-11-30T01:41:00Z",
    "why_it_governs": "Citations require a session read.",
    "how_this_build_will_embody_it": "Every §/A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-11-30T01:41:00Z",
    "why_it_governs": "A lesson sits in a gate: the CHECK is now in the database, not only in categoryValue.",
    "how_this_build_will_embody_it": "0414 live; probe of seven values."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-11-30T01:41:00Z",
    "why_it_governs": "Schema-complete is not built: co-owners see the categories on the board.",
    "how_this_build_will_embody_it": "Forecast GET returns them."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-11-30T01:41:00Z",
    "why_it_governs": "Verified means the canonical command ran.",
    "how_this_build_will_embody_it": "npm run check, exit code read, before the commit."
  }
]
```
