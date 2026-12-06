---
started_at: 2026-12-06T06:43:23Z
trigger: Revenue menu line 15 (deal board, Gong F20.1) PARTIAL after R15a: columns are fixed - no column chooser.
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - The deal board's columns can be hidden and shown, and a saved view keeps them

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: dealBoard.ts: BOARD_COLUMNS, COLUMN_WORDS, visibleColumns (pure), BoardFilters.hide; sameFilters ignores hide. deal-views route zod accepts hide (known column names only). DealBoard: a Columns control (checkboxes for every column but the deal's; playbook only when a deal has one), header and cells drawn only for shown columns, group header spans them; Clear and ready-made views keep the hidden columns; Save view stores them. Tests: lib +2, route +1, render +1.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: A23: close PARTIAL rows that need no founder decision.
- why-this-problem-exists: A manager who reviews the board for one purpose (say amounts and close dates) had to read past every other column; Gong's deal board lets each person choose columns and keep them with a saved view.
- record-consulted: Saved views store a JSON object (0371: object, at most 2,000 characters; 0388: no search text), and the route's zod object strips unknown keys - so the new key must be in the schema or it would silently not be saved.
- conflicts-with-framework: NONE.
- ambiguities: A tab stores the columns it hides, not the ones it shows, so a column added later appears in old tabs [INFERRED: safer default than vanishing]. Hidden columns are not a filter: Clear and ready-made views keep them, and a ready-made view still reads as chosen [INFERRED: Clear means 'clear filters'].

## FOUR-LAYER
1. build-structure: one column list and one pure function beside the filters; no schema change.
2. operational-effect: hiding 'To do' removes its header and cells; Columns (1 hidden) says so; Save view sends hide; a rolled-back live insert as a signed-in user stored and read back a view hiding all 9 columns [OBSERVED].
3. composition: filters, recipes, saved views and the status tiles unchanged; the group header spans the shown columns.
4. UI: a 'Columns' button beside Clear opens one row of checkboxes.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-06T06:45:37Z",
    "why_it_governs": "Understand first: read the saved-view schema and its database checks, which showed an unknown key would be silently stripped, so hide had to be named in the schema.",
    "how_this_build_will_embody_it": "deal-views route, 0371, 0388."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-06T06:45:37Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at, after started_at."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-06T06:45:37Z",
    "why_it_governs": "Outside view: a board with every column is noise for someone who reviews one thing; choosing columns is what makes a saved view a working view.",
    "how_this_build_will_embody_it": "why."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-06T06:45:37Z",
    "why_it_governs": "Holistic: the hidden columns ride in the same filters object; filterDeals ignores them, so no deal changes membership anywhere.",
    "how_this_build_will_embody_it": "dealBoard.ts."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-06T06:45:37Z",
    "why_it_governs": "Traced: Columns -> untick To do -> the column goes -> Save view 'Lean' -> reopening the view restores it; Clear keeps the columns.",
    "how_this_build_will_embody_it": "render test."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-06T06:45:37Z",
    "why_it_governs": "Thought first about Clear and recipes overwriting the choice; both now keep it, each with a test.",
    "how_this_build_will_embody_it": "mutations."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-06T06:45:37Z",
    "why_it_governs": "No outside setting: app code over an existing JSON column, checked live.",
    "how_this_build_will_embody_it": "probe."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-06T06:45:37Z",
    "why_it_governs": "Not an audit build: a filter on the presentation layer, resting on the existing filter function.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-06T06:45:37Z",
    "why_it_governs": "One function decides which columns show (visibleColumns); header, cells and span all read it.",
    "how_this_build_will_embody_it": "DealBoard.tsx."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-12-06T06:45:37Z",
    "why_it_governs": "Saved views stay append-only rows (latest per name wins, 0371); hiding a column writes nothing until a view is saved.",
    "how_this_build_will_embody_it": "0371."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-06T06:45:37Z",
    "why_it_governs": "Column names only, never a customer's words, so erasure is unaffected.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-06T06:45:37Z",
    "why_it_governs": "No problem surfaced by the System.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-06T06:45:37Z",
    "why_it_governs": "Not a suggestion surface: a display choice the person makes.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-06T06:45:37Z",
    "why_it_governs": "Nothing hidden silently: the button says how many columns are hidden.",
    "how_this_build_will_embody_it": "render test."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-06T06:45:37Z",
    "why_it_governs": "No metric changes: display only.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-12-06T06:45:37Z",
    "why_it_governs": "Checklist run; no founder decision needed.",
    "how_this_build_will_embody_it": "Same scope pattern."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-06T06:45:37Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-06T06:45:37Z",
    "why_it_governs": "Citations require a session read.",
    "how_this_build_will_embody_it": "Every § and A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-06T06:45:37Z",
    "why_it_governs": "Each rule fails a test when removed: 7 of 7.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-06T06:45:37Z",
    "why_it_governs": "Reachable: the Columns button sits in the board's filter row.",
    "how_this_build_will_embody_it": "DealBoard.tsx."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-06T06:45:37Z",
    "why_it_governs": "'Verified' means npm run check, named.",
    "how_this_build_will_embody_it": "Ran npm run check before commit."
  },
  {
    "id": "A35",
    "source_file": "ThinkerThinker.md",
    "line_range": "900-919",
    "read_at": "2026-12-06T06:45:37Z",
    "why_it_governs": "Named the reliance: the deal-views zod schema must list hide or saving drops it; a test pins that.",
    "how_this_build_will_embody_it": "route test."
  },
  {
    "id": "A39",
    "source_file": "ThinkerThinker.md",
    "line_range": "1026-1041",
    "read_at": "2026-12-06T06:45:37Z",
    "why_it_governs": "Not an AI surface: columns are a display choice with no model call, so there is no AI output to check.",
    "how_this_build_will_embody_it": "None."
  }
]
```
