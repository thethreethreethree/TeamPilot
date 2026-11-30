---
started_at: 2026-11-30T22:35:00Z
trigger: Founder picker "Board recipes and adoption (Recommended)" (RSS plan Phase 17; Gong F20.13, F18.1, F18.2, F18.5).
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - Board recipes; adoption by deal; win rate said vs not

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: dealBoard.ts BOARD_RECIPES + sameFilters; DealBoard 'Views' chips; adoption.ts dealAdoption + MIN_CLOSED_FOR_RATE; adoption-board ?basis=deals; AdoptionBoard 'By deal' view; plan Phase 17.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: ready-made deal-board views (F20.13), deal-based adoption (F18.1/F18.2), and win rate when a message is said vs not (F18.5).
- why-this-problem-exists: the board had only personal saved views; adoption was per call only, so a deal with many calls weighed more than a deal with one; nothing related a message to outcomes.
- record-consulted: gap scan rows; gong-teardown F20.13/F18.1/F18.2/F18.5; deal-views route (0371); dealBoard.ts filterDeals; adoption.ts computeAdoption; adoption-board route; remote_prospect_calls (one deal per call); remote_prospects_current.
- conflicts-with-framework: NONE.
- ambiguities: F18.5's source says Gong's help doesn't describe it; built as what happened alongside, with counts and a minimum per side, never as a cause.

## FOUR-LAYER
1. build-structure: no new table; recipes are filters; deal adoption reuses computeAdoption's call rule.
2. operational-effect: a recipe narrows the board; By deal counts each deal once; win rates show only with enough closed deals.
3. synergetic-comp: recipes can be saved as personal views; By deal sits beside By call and By team on the same board.
4. surface: chips with a reason on hover; a table with counts beside every rate and a plain caveat.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-11-30T22:36:00Z",
    "why_it_governs": "Understand first: the teardown marks F18.5 as a marketing claim Gong's help doesn't describe; the build states only what the record shows.",
    "how_this_build_will_embody_it": "Counts beside every rate."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-11-30T22:36:00Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at, after started_at."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-11-30T22:36:00Z",
    "why_it_governs": "Outside view: a manager could read 'won 75% when said' as proof; the board says it isn't.",
    "how_this_build_will_embody_it": "Plain caveat under the table."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-11-30T22:36:00Z",
    "why_it_governs": "Holistic: deal adoption must count the same calls as call adoption, or the two views disagree.",
    "how_this_build_will_embody_it": "dealAdoption uses computeAdoption's filters."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-11-30T22:36:00Z",
    "why_it_governs": "Four layers: no schema; each view behaves; recipes save as views; chips and table with counts.",
    "how_this_build_will_embody_it": "Tests."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-11-30T22:36:00Z",
    "why_it_governs": "Proactive: a recipe highlight compared filters by key order; replaced by sameFilters.",
    "how_this_build_will_embody_it": "sameFilters."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-11-30T22:36:00Z",
    "why_it_governs": "External config: this phase needs no migration, environment variable or dashboard setting — it reads tables that already exist.",
    "how_this_build_will_embody_it": "Nothing to verify outside the repo."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-11-30T22:36:00Z",
    "why_it_governs": "The gap scan named these PARTIAL.",
    "how_this_build_will_embody_it": "Rows move to built."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-11-30T22:36:00Z",
    "why_it_governs": "Single source: recipes are filterDeals' filters; the minimum lives in one constant the UI reads.",
    "how_this_build_will_embody_it": "MIN_CLOSED_FOR_RATE imported."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-11-30T22:36:00Z",
    "why_it_governs": "Append-only: read only; nothing stored by this phase.",
    "how_this_build_will_embody_it": "No writes."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-11-30T22:36:00Z",
    "why_it_governs": "Erasure: this phase stores nothing new — recipes are code, and adoption is computed on read — so nothing here needs the erasure route.",
    "how_this_build_will_embody_it": "No new storage."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-11-30T22:36:00Z",
    "why_it_governs": "The Understanding Gate governs surfaced problems; this build surfaces none, so no signal threshold applies.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-11-30T22:36:00Z",
    "why_it_governs": "Guide, don't overtake: the board shows; managers decide what a message is worth.",
    "how_this_build_will_embody_it": "No recommendation."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-11-30T22:36:00Z",
    "why_it_governs": "No claim the system can't back: a win rate on fewer than five closed deals shows a dash, with the count.",
    "how_this_build_will_embody_it": "Minimum per side."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-11-30T22:36:00Z",
    "why_it_governs": "Measurement: outcome (won/lost) anchors the comparison, never whether the message was adopted alone.",
    "how_this_build_will_embody_it": "Win rate on closed deals."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-11-30T22:36:00Z",
    "why_it_governs": "Checklist: built from the founder's picker choice, written into the plan first.",
    "how_this_build_will_embody_it": "07-BUILD-ORDER and 02-FEATURE-MENU rows."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-11-30T22:36:00Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-11-30T22:36:00Z",
    "why_it_governs": "Citations require a session read.",
    "how_this_build_will_embody_it": "Every §/A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-11-30T22:36:00Z",
    "why_it_governs": "A lesson sits in a gate: the minimum is a constant the calculation and the caption share.",
    "how_this_build_will_embody_it": "One constant."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-11-30T22:36:00Z",
    "why_it_governs": "Schema-complete is not built: recipes on the board, By deal on the adoption board.",
    "how_this_build_will_embody_it": "Mounted."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-11-30T22:36:00Z",
    "why_it_governs": "Verified means the canonical command ran.",
    "how_this_build_will_embody_it": "npm run check, exit code read, before the commit."
  }
]
```
