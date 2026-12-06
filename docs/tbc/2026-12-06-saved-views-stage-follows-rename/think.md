---
started_at: 2026-12-06T11:32:18Z
trigger: §1.5.2 sweep after the ground-up audit: saved deal-board views store the stage filter as a name, the last surface of the 0446 rename class.
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - A saved deal-board view keeps its stage when the stage is renamed

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: 0452: computed field deal_board_views_current.stage_now (0446's rss_stage_label_now from the view's created_at; '(none)' and unknown names as written). deal-views GET selects it and returns each view's filters with the stage as named today (dealBoard.withStageNow). Route tests +4.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: A23: keep building and auditing; close the stage-rename class wherever a stage name is stored.
- why-this-problem-exists: Since 0446 a deal's stage reads as the stage's name today, so a view saved on 'Proposal' matched no deal after 'Proposal' became 'Offer': an empty board with no word of why.
- record-consulted: Production had 0 saved views (read-only count) [OBSERVED], so nobody was affected. Probe (rolled back) as a signed-in user [OBSERVED]: Late (Proposal) -> Offer; a view saved after the rename on the new 'Proposal' -> Proposal; '(none)' -> '(none)'; unknown 'Ghost' -> 'Ghost'; no stage -> null; another company sees 0; anon refused.
- conflicts-with-framework: NONE.
- ambiguities: A stage removed from the list keeps the name as written (0446's rule); the board then shows no deals for it, as before.

## FOUR-LAYER
1. build-structure: a computed field over the existing resolver; the route consumes it.\n2. operational-effect: a saved view opens on its stage's deals after a rename.\n3. composition: saving, ready-made views and the board filter unchanged.\n4. UI: none changed; the stage picker now shows the current name.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-06T11:34:04Z",
    "why_it_governs": "Understand first: views store the stage name (route zod, 0371 filters jsonb); the board compares names to the resolved stage label.",
    "how_this_build_will_embody_it": "deal-views route, dealBoard.filterDeals."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-06T11:34:04Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at, after started_at."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-06T11:34:04Z",
    "why_it_governs": "Outside view: a rep who saved 'Late proposals' and sees it empty after a manager's rename would think the deals vanished.",
    "how_this_build_will_embody_it": "why."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-06T11:34:04Z",
    "why_it_governs": "Holistic: only GET output changes; stored rows, POST, recipes and filters untouched.",
    "how_this_build_will_embody_it": "route tests."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-06T11:34:04Z",
    "why_it_governs": "Traced: manager renames stage -> rep opens saved view -> board filters on the current name and lists the deals.",
    "how_this_build_will_embody_it": "probe, route test."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-06T11:34:04Z",
    "why_it_governs": "Thought first: which other stored copies of a stage name exist after 0446-0451; saved views were the one left.",
    "how_this_build_will_embody_it": "grep of stage in stored filters."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-06T11:34:04Z",
    "why_it_governs": "No outside setting: database and app code only.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-06T11:34:04Z",
    "why_it_governs": "Follows the 2026-12-06 ground-up audit; this closes a gap found by its sweep.",
    "how_this_build_will_embody_it": "docs/audits/2026-12-06-ground-up-audit-since-11-30.md."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-06T11:34:04Z",
    "why_it_governs": "Which stage a name meant is decided by rss_stage_key via rss_stage_label_now; the route consumes stage_now, never re-derives it.",
    "how_this_build_will_embody_it": "0452, withStageNow."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-12-06T11:34:04Z",
    "why_it_governs": "Nothing rewritten: views stay as saved; the name is resolved on read.",
    "how_this_build_will_embody_it": "0452."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-06T11:34:04Z",
    "why_it_governs": "Stage names and ids are company settings, not customer data; erasure unaffected.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-06T11:34:04Z",
    "why_it_governs": "No problem surfaced by the System.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-06T11:34:04Z",
    "why_it_governs": "Nothing decided for the person: the manager's rename is applied as they meant it.",
    "how_this_build_will_embody_it": "UI."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-06T11:34:04Z",
    "why_it_governs": "Honest failure: a failed view read is a 500, never an empty list.",
    "how_this_build_will_embody_it": "route test."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-06T11:34:04Z",
    "why_it_governs": "Measurement unaffected, verdict: a saved filter is navigation, not a metric; nothing counted changes.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-12-06T11:34:04Z",
    "why_it_governs": "Checklist run; no founder decision needed: a defect in a built row, fixed in its own terms.",
    "how_this_build_will_embody_it": "Same scope pattern."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-06T11:34:04Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-06T11:34:04Z",
    "why_it_governs": "Citations require a session read.",
    "how_this_build_will_embody_it": "Every § and A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-06T11:34:04Z",
    "why_it_governs": "The rule fails a test when removed: 2 of 2 mutants.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-06T11:34:04Z",
    "why_it_governs": "Reachable: Pipeline → Board → saved views.",
    "how_this_build_will_embody_it": "DealBoard.tsx."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-06T11:34:04Z",
    "why_it_governs": "'Verified' means npm run check, named.",
    "how_this_build_will_embody_it": "Ran npm run check before commit."
  },
  {
    "id": "A35",
    "source_file": "ThinkerThinker.md",
    "line_range": "900-919",
    "read_at": "2026-12-06T11:34:04Z",
    "why_it_governs": "Named the reliance: views are append-only (0371 no-update rule), so created_at dates the name the person picked.",
    "how_this_build_will_embody_it": "0371."
  },
  {
    "id": "A39",
    "source_file": "ThinkerThinker.md",
    "line_range": "1026-1041",
    "read_at": "2026-12-06T11:34:04Z",
    "why_it_governs": "Not an AI surface change, verdict: a filter value on the board; no model call.",
    "how_this_build_will_embody_it": "None."
  }
]
```
