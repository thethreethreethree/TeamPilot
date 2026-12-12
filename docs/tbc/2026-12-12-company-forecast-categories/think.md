---
started_at: 2026-12-12T08:00:07Z
trigger: Founder 2026-12-12 picker "Deals & forecast (Recommended)"; second item of the batch.
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - Gong gap C-FCST-06: each company edits its forecast categories (0462)

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: 0462 deal_category_lists (append-only, managers insert, company reads, MFA) + view + label on the category event; dealCategory parseCategoryList/shownCategory; /api/coach/remote/deal-categories; deal route checks a label is on the list; useDealCategories; board column, filter, roll-up and CategoriesEditor; panel CategoryPicker; rls-audit allowlist (append-only rules); sql-harness claim.
- canonical-gate: `npm run check` (with local Postgres 16 on 5433)

## UNDERSTANDING
- request-restated: Founder picker 2026-12-12: "Company edits its list (Recommended)".
- why-this-problem-exists: [OBSERVED] GAP-STATUS.md C-FCST-06 PARTIAL: "Deal categories are Commit / Best case / Pipeline / Omitted, fixed; no Most likely, Must win". 0412 checked category against those four only.
- record-consulted: [OBSERVED] 0371 deal_stage_lists pattern; 0412 event constraint; forecast.ts categoryTotal reads the base.
- conflicts-with-framework: NONE.
- ambiguities: [INFERRED] entries map to the four bases so forecast maths and submissions are unchanged; the forecast board still submits Commit and Best case.

## FOUR-LAYER
1. build-structure: facts in SQL, the rule in dealRisk (tested), one migration.
2. operational-effect: a deal with a competitor named lately, or a close date before its next call, is flagged.
3. composition: board pill, panel Warnings tab, nightly snapshot and Ask all read dealRisk.
4. UI: one more line in the Warnings tab naming the competitors.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-12T08:00:09Z",
    "why_it_governs": "The gap was diagnosed from the 577-item Gong catalogue checked against code before any line was written.",
    "how_this_build_will_embody_it": "think."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-12T08:00:09Z",
    "why_it_governs": "CLAUDE.md and ThinkerThinker.md are in the tree and were opened this session; hashes match HEAD.",
    "how_this_build_will_embody_it": "front matter."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-12T08:00:09Z",
    "why_it_governs": "Outside view: a sales org runs its forecast call in its own words (Most likely, Must win), as Gong lets ops rename.",
    "how_this_build_will_embody_it": "why."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-12T08:00:09Z",
    "why_it_governs": "Holistic: every forecast sum still reads the base category; the label only names and splits; saved views and the deal route accept it.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-12T08:00:09Z",
    "why_it_governs": "Workflow: a manager edits the list from the board bar; the panel picker and board column refresh through one hook event.",
    "how_this_build_will_embody_it": "layers."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-12T08:00:09Z",
    "why_it_governs": "Searched adjacent: a stale form (list changed while open) is refused 409 by the deal route, never stored as a wrong label.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-12T08:00:09Z",
    "why_it_governs": "No external config: display only, from data already loaded.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-12T08:00:09Z",
    "why_it_governs": "The gap status is the ground-up audit of the revenue stack against Gong, by area.",
    "how_this_build_will_embody_it": "record."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-12T08:00:09Z",
    "why_it_governs": "The database CHECK is the authority; parseCategoryList mirrors it term for term with tests on each term.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "339-346",
    "read_at": "2026-12-12T08:00:09Z",
    "why_it_governs": "Nothing is stored or updated; the board reads replayed deal state.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-12T08:00:09Z",
    "why_it_governs": "Erasure unaffected: deal names and counts only, already on screen.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-12T08:00:09Z",
    "why_it_governs": "Understanding gate unaffected, verdict: no problem surfacing changes in this build.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-12T08:00:09Z",
    "why_it_governs": "Guide-don't-overtake unaffected: no AI behaviour is added; numbers are shown, not acted on.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-12T08:00:09Z",
    "why_it_governs": "A stored list that does not parse is a 500, never a silent default; a removed entry shows as its base.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-12T08:00:09Z",
    "why_it_governs": "Measurement unaffected: warnings are facts a rep can check, not scores.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "450-500",
    "read_at": "2026-12-12T08:00:09Z",
    "why_it_governs": "Checklist run; the founder chose Deals & forecast first through a picker (AMD-013).",
    "how_this_build_will_embody_it": "request."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-12T08:00:09Z",
    "why_it_governs": "Methodology in the working tree governs this build, opened from the tree this session.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-12T08:00:09Z",
    "why_it_governs": "Every section cited in this record and the commit has a session read in this manifest.",
    "how_this_build_will_embody_it": "manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-12T08:00:09Z",
    "why_it_governs": "The 0462 sql-harness claim fails with 0462 moved aside and passes with it.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-12T08:00:09Z",
    "why_it_governs": "Reachable: the editor sits beside Stages on the board for managers; reps pick from the list on every deal.",
    "how_this_build_will_embody_it": "layers."
  },
  {
    "id": "A35",
    "source_file": "ThinkerThinker.md",
    "line_range": "900-919",
    "read_at": "2026-12-12T08:00:09Z",
    "why_it_governs": "Named the reliance: shownCategory trusts the list read; on a failed read the panel says it shows the standard four.",
    "how_this_build_will_embody_it": "ambiguities."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-12T08:00:09Z",
    "why_it_governs": "'Verified' means npm run check with its exit code, not the scoped vitest runs.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A39",
    "source_file": "ThinkerThinker.md",
    "line_range": "1026-1041",
    "read_at": "2026-12-12T08:00:09Z",
    "why_it_governs": "AI surface unaffected: Ask pipeline receives the same rows plus a category word.",
    "how_this_build_will_embody_it": "scope."
  }
]
```
