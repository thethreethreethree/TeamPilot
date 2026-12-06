---
started_at: 2026-12-06T05:58:34Z
trigger: Feature-menu check (f7742d4): Revenue line 15 (deal board, Gong F20.1) PARTIAL — no amount filter.
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - The deal board filters by an amount range

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: dealBoard.ts BoardFilters minAmount/maxAmount (inclusive; a bound set leaves out deals with no amount); deal-views route accepts them (non-negative numbers ≤ 1e12) so saved tabs keep a range; DealBoard 'Amount from / to' inputs (digits, commas and spaces ignored, anything else ignored). Tests: lib +1, route +1, render +1. Revenue menu line 15 tag updated.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: A23: close PARTIAL rows that need no founder decision.
- why-this-problem-exists: A manager reviewing big deals (or clearing out small ones) had no way to narrow the board by size, one of the board filters Gong's deals page has.
- record-consulted: filterDeals is the one filter function (board, saved views and recipes use it); deal_board_views.filters is a JSON object with a size check (0371) and no search text (0388), so new keys need no migration.
- conflicts-with-framework: NONE.
- ambiguities: A deal with no amount is left out whenever a bound is set (unknown is not in any range); the roll-up's unpriced count still shows them when no bound is set [INFERRED: rollUp already treats unpriced apart].

## FOUR-LAYER
1. build-structure: two optional keys in the one filter type and the one zod schema.
2. operational-effect: from 10,000 keeps 25,000 and drops 500 and unpriced; clearing restores all.
3. composition: saved tabs and recipes carry the range through the same filters; nothing else reads them.
4. UI: two small inputs before the search box.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-06T06:00:01Z",
    "why_it_governs": "Understand first: read filterDeals, the saved-view schema and its database checks before adding keys, so no migration was needed.",
    "how_this_build_will_embody_it": "dealBoard.ts, 0371, 0388."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-06T06:00:01Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at, after started_at."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-06T06:00:01Z",
    "why_it_governs": "Outside view: a manager's first question about a pipeline is often 'show me the big ones'; without it the board is scrolled by eye.",
    "how_this_build_will_embody_it": "why."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-06T06:00:01Z",
    "why_it_governs": "Holistic: one filter function feeds the board, recipes and saved tabs, so the range behaves the same everywhere.",
    "how_this_build_will_embody_it": "dealBoard.ts."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-06T06:00:01Z",
    "why_it_governs": "Traced: type 10,000 in Amount from -> only deals of 10,000 and up remain -> save as a tab -> reopening the tab keeps the range.",
    "how_this_build_will_embody_it": "render + route tests."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-06T06:00:01Z",
    "why_it_governs": "Taken from the menu check's PARTIAL list, because it was the one gap on that row needing no decision.",
    "how_this_build_will_embody_it": "f7742d4."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-06T06:00:01Z",
    "why_it_governs": "No outside setting: app code and an existing JSON column, so nothing waits on a dashboard or env value.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-06T06:00:01Z",
    "why_it_governs": "Not an audit build: a filter on the presentation layer, resting on the existing filter function.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-06T06:00:01Z",
    "why_it_governs": "One filter function decides; the board never re-derives membership from amounts itself.",
    "how_this_build_will_embody_it": "filterDeals."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-12-06T06:00:01Z",
    "why_it_governs": "Saved views are appended rows (latest per name wins, 0371), so a saved range is a new row, never an edit.",
    "how_this_build_will_embody_it": "0371."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-06T06:00:01Z",
    "why_it_governs": "Only numbers are saved with a view, never a customer's words, so erasure has nothing new to reach.",
    "how_this_build_will_embody_it": "0388 pattern."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-06T06:00:01Z",
    "why_it_governs": "No problem surfaced by the System.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-06T06:00:01Z",
    "why_it_governs": "Not a suggestion surface: a filter the person sets.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-06T06:00:01Z",
    "why_it_governs": "Unknown amounts are never treated as zero: they are left out of a range and still counted apart in roll-ups.",
    "how_this_build_will_embody_it": "lib test."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-06T06:00:01Z",
    "why_it_governs": "No metric changes: a view filter changes what is shown, not any total or forecast.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-12-06T06:00:01Z",
    "why_it_governs": "Checklist run; no founder decision needed.",
    "how_this_build_will_embody_it": "Same scope pattern."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-06T06:00:01Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-06T06:00:01Z",
    "why_it_governs": "Citations require a session read.",
    "how_this_build_will_embody_it": "Every § and A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-06T06:00:01Z",
    "why_it_governs": "Each rule fails a test when removed (mutations).",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-06T06:00:01Z",
    "why_it_governs": "Reachable: the inputs sit in the board's filter row for everyone who opens the pipeline board.",
    "how_this_build_will_embody_it": "DealBoard."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-06T06:00:01Z",
    "why_it_governs": "'Verified' means npm run check, named.",
    "how_this_build_will_embody_it": "Ran npm run check before commit."
  },
  {
    "id": "A35",
    "source_file": "ThinkerThinker.md",
    "line_range": "900-919",
    "read_at": "2026-12-06T06:00:01Z",
    "why_it_governs": "Named the reliance: deal_board_views.filters accepts any JSON object under 2000 characters without 'q' (0371, 0388).",
    "how_this_build_will_embody_it": "migrations."
  },
  {
    "id": "A39",
    "source_file": "ThinkerThinker.md",
    "line_range": "1026-1041",
    "read_at": "2026-12-06T06:00:01Z",
    "why_it_governs": "Not an AI surface: a numeric filter; no model involved.",
    "how_this_build_will_embody_it": "dealBoard.ts."
  }
]
```
