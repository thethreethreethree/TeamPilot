---
started_at: 2026-12-06T11:35:46Z
trigger: §1.5.2 neighbour of 0452: a saved view on a stage that is gone from the list and from every deal.
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - The board's stage picker shows the stage it is filtering on

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: DealBoard stageNames also lists the current stage filter (not '(none)'). Render test +1.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: A23: keep building and auditing; close the stage-rename class wherever a stage name is stored.
- why-this-problem-exists: A view on a removed stage hid every deal while the picker read 'Any stage', because its value was not among the options: an empty board that claims no filter.
- record-consulted: Render test [OBSERVED]: applying a saved view on 'Ghost' shows 'Ghost' in the picker and no deals. 0 saved views in production (read-only, earlier today).
- conflicts-with-framework: NONE.
- ambiguities: A stage filter differing from a listed name only by case adds a second option; filtering is case-insensitive, so the result is the same.

## FOUR-LAYER
1. build-structure: one line in the picker's option list.\n2. operational-effect: the picker tells the truth about the filter.\n3. composition: filters, saved views and recipes unchanged.\n4. UI: one extra option, only while filtering on it.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-06T11:35:47Z",
    "why_it_governs": "Understand first: a select whose value is not an option shows its first option; stageNames held only list and deal names.",
    "how_this_build_will_embody_it": "DealBoard.tsx."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-06T11:35:47Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at, after started_at."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-06T11:35:47Z",
    "why_it_governs": "Outside view: a rep sees 'Any stage' and no deals and concludes there are none.",
    "how_this_build_will_embody_it": "why."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-06T11:35:47Z",
    "why_it_governs": "Holistic: only the picker's options change; filterDeals and grouping untouched.",
    "how_this_build_will_embody_it": "render test."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-06T11:35:47Z",
    "why_it_governs": "Traced: open saved view -> picker reads its stage -> rep can clear it.",
    "how_this_build_will_embody_it": "render test."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-06T11:35:47Z",
    "why_it_governs": "Thought first about the 0452 neighbour: a stage that resolves to no current name.",
    "how_this_build_will_embody_it": "0452 ambiguities."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-06T11:35:47Z",
    "why_it_governs": "No outside setting: database and app code only.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-06T11:35:47Z",
    "why_it_governs": "Follows the 2026-12-06 ground-up audit; this closes a gap found by its sweep.",
    "how_this_build_will_embody_it": "docs/audits/2026-12-06-ground-up-audit-since-11-30.md."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-06T11:35:47Z",
    "why_it_governs": "The filter value is the board's own state; nothing is re-derived.",
    "how_this_build_will_embody_it": "DealBoard.tsx."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-12-06T11:35:47Z",
    "why_it_governs": "Append-only untouched, verdict: the picker only lists the filter's own value; no event, view or row is written or rewritten.",
    "how_this_build_will_embody_it": "DealBoard.tsx."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-06T11:35:47Z",
    "why_it_governs": "Stage names and ids are company settings, not customer data; erasure unaffected.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-06T11:35:47Z",
    "why_it_governs": "No problem surfaced by the System.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-06T11:35:47Z",
    "why_it_governs": "Nothing decided for the person: the manager's rename is applied as they meant it.",
    "how_this_build_will_embody_it": "UI."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-06T11:35:47Z",
    "why_it_governs": "Honest surface: the picker no longer claims no filter over a filtered board.",
    "how_this_build_will_embody_it": "why."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-06T11:35:47Z",
    "why_it_governs": "Measurement unaffected, verdict: a saved filter is navigation, not a metric; nothing counted changes.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-12-06T11:35:47Z",
    "why_it_governs": "Checklist run; no founder decision needed: a defect in a built row, fixed in its own terms.",
    "how_this_build_will_embody_it": "Same scope pattern."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-06T11:35:47Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-06T11:35:47Z",
    "why_it_governs": "Citations require a session read.",
    "how_this_build_will_embody_it": "Every § and A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-06T11:35:47Z",
    "why_it_governs": "The rule fails a test when removed: 1 of 1.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-06T11:35:47Z",
    "why_it_governs": "Reachable, verdict: the picker sits on Pipeline → Board, where saved views are opened.",
    "how_this_build_will_embody_it": "DealBoard.tsx."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-06T11:35:47Z",
    "why_it_governs": "'Verified' means npm run check, named.",
    "how_this_build_will_embody_it": "Ran npm run check before commit."
  },
  {
    "id": "A35",
    "source_file": "ThinkerThinker.md",
    "line_range": "900-919",
    "read_at": "2026-12-06T11:35:47Z",
    "why_it_governs": "Named the reliance: browsers show the first option for a value that is not an option.",
    "how_this_build_will_embody_it": "jsdom test reproduces it."
  },
  {
    "id": "A39",
    "source_file": "ThinkerThinker.md",
    "line_range": "1026-1041",
    "read_at": "2026-12-06T11:35:47Z",
    "why_it_governs": "Not an AI surface change, verdict: a filter value on the board; no model call.",
    "how_this_build_will_embody_it": "None."
  }
]
```
