---
started_at: 2026-12-12T08:09:00Z
trigger: Founder 2026-12-12 picker "Deals & forecast (Recommended)"; fifth item of the batch.
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - Gong gap C-FCST-05: the forecast rolls up by region and product line (0463)

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: 0463 region and product_line event kinds with a text-only check; prospects.ts and the deal route read them; macroMode eventValue; dealGroups latestText, groupRollUp, valuesInUse; ForecastBoard Roll up by switch and GroupTable; deal panel inputs; fieldHistory labels; sql-harness claim.
- canonical-gate: `npm run check` (with local Postgres 16 on 5433)

## UNDERSTANDING
- request-restated: Founder picker 2026-12-12 "Deals & forecast (Recommended)": roll-ups by region and product line.
- why-this-problem-exists: [OBSERVED] GAP-STATUS.md C-FCST-05 MISSING: the board rolls up by person only; a deal had no region or product line to group by.
- record-consulted: [OBSERVED] 0313 source kind and its view re-run guard; 0412 kind check; 0440/0446/0457 view redefinitions.
- conflicts-with-framework: NONE.
- ambiguities: [INFERRED] submitted numbers are per person, so group rows show the deals marked Commit and Best case, said under the table.

## FOUR-LAYER
1. build-structure: two event kinds, no new table or view column; pure roll-up in dealGroups.ts, tested.
2. operational-effect: the board shows closed won, open closing and marked Commit/Best case per region or product line.
3. composition: the same deals, splits and categories as the person rows; groups add up to the whole board.
4. UI: a three-way switch above the table; a Not set row and a hint when nothing is set.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-12T08:09:02Z",
    "why_it_governs": "The gap was diagnosed from the 577-item Gong catalogue checked against code before any line was written.",
    "how_this_build_will_embody_it": "think."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-12T08:09:02Z",
    "why_it_governs": "CLAUDE.md and ThinkerThinker.md are in the tree and were opened this session; hashes match HEAD.",
    "how_this_build_will_embody_it": "front matter."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-12T08:09:02Z",
    "why_it_governs": "Outside view: a sales leader asks how EMEA or a product is tracking this quarter, not only each rep; Gong rolls up by both.",
    "how_this_build_will_embody_it": "why."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-12T08:09:02Z",
    "why_it_governs": "Holistic: the view remote_prospects_current is NOT widened, so older migrations that redefine it still re-run; the pipeline list reads the events.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-12T08:09:02Z",
    "why_it_governs": "Workflow: a rep sets Region and Product line beside Source on the deal; the board switches Person, Region, Product line.",
    "how_this_build_will_embody_it": "layers."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-12T08:09:02Z",
    "why_it_governs": "Searched adjacent: the stage-reader guard now names exactly which raw kinds are read, and field history labels the two new kinds.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-12T08:09:02Z",
    "why_it_governs": "No external config: display only, from data already loaded.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-12T08:09:02Z",
    "why_it_governs": "The gap status is the ground-up audit of the revenue stack against Gong, by area.",
    "how_this_build_will_embody_it": "record."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-12T08:09:02Z",
    "why_it_governs": "The forecast category verdict is still latestCategories; region and product line are read once and consumed by the board.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "339-346",
    "read_at": "2026-12-12T08:09:02Z",
    "why_it_governs": "Nothing is stored or updated; the board reads replayed deal state.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-12T08:09:02Z",
    "why_it_governs": "Erasure unaffected: deal names and counts only, already on screen.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-12T08:09:02Z",
    "why_it_governs": "Understanding gate unaffected, verdict: no problem surfacing changes in this build.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-12T08:09:02Z",
    "why_it_governs": "Guide-don't-overtake unaffected: no AI behaviour is added; numbers are shown, not acted on.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-12T08:09:02Z",
    "why_it_governs": "A failed read of the region or product line is a 500, never shown as not set; deals without one form a Not set row.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-12T08:09:02Z",
    "why_it_governs": "Measurement unaffected: warnings are facts a rep can check, not scores.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "450-500",
    "read_at": "2026-12-12T08:09:02Z",
    "why_it_governs": "Checklist run; the founder chose Deals & forecast first through a picker (AMD-013).",
    "how_this_build_will_embody_it": "request."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-12T08:09:02Z",
    "why_it_governs": "Methodology in the working tree governs this build, opened from the tree this session.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-12T08:09:02Z",
    "why_it_governs": "Every section cited in this record and the commit has a session read in this manifest.",
    "how_this_build_will_embody_it": "manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-12T08:09:02Z",
    "why_it_governs": "The 0463 claim needs the new kinds: before 0463 the kind check refuses region, so its first assertion fails.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-12T08:09:02Z",
    "why_it_governs": "Reachable: the Roll up by switch sits on the Forecast tab for everyone; the inputs on every deal panel.",
    "how_this_build_will_embody_it": "layers."
  },
  {
    "id": "A35",
    "source_file": "ThinkerThinker.md",
    "line_range": "900-919",
    "read_at": "2026-12-12T08:09:02Z",
    "why_it_governs": "Named the reliance: groups match by lowercase text; a typo makes its own group, eased by suggestions of values in use.",
    "how_this_build_will_embody_it": "ambiguities."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-12T08:09:02Z",
    "why_it_governs": "'Verified' means npm run check with its exit code, not the scoped vitest runs.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A39",
    "source_file": "ThinkerThinker.md",
    "line_range": "1026-1041",
    "read_at": "2026-12-12T08:09:02Z",
    "why_it_governs": "AI surface unaffected: Ask pipeline receives the same rows plus two short words.",
    "how_this_build_will_embody_it": "scope."
  }
]
```
