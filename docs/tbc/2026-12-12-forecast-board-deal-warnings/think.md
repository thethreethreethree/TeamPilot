---
started_at: 2026-12-12T07:01:35Z
trigger: Founder 2026-12-12 picker "Deals & forecast (Recommended)"; second item of the batch.
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - Gong gap C-FCST-19: deals with warnings flagged on the forecast board

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: forecast.ts warnedDeals (pure, judge passed in); ForecastBoard shows "N at risk · N watch" under Open closing per person and for the team, with the deal names on hover.
- canonical-gate: `npm run check` (with local Postgres 16 on 5433)

## UNDERSTANDING
- request-restated: Founder 2026-12-12 picker: Deals & forecast first.
- why-this-problem-exists: [OBSERVED] GAP-STATUS.md C-FCST-19 PARTIAL: "Board shows deals behind each submitted cell; their warnings aren't flagged on the forecast board."
- record-consulted: [OBSERVED] RemotePipeline passes the full prospect rows (with signals) to ForecastBoard; dealRisk and useRiskLimits already serve the deal board.
- conflicts-with-framework: NONE.
- ambiguities: [INFERRED] only open deals closing in the quarter are flagged, the same set as Open closing.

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
    "read_at": "2026-12-12T07:01:38Z",
    "why_it_governs": "The gap was diagnosed from the 577-item Gong catalogue checked against code before any line was written.",
    "how_this_build_will_embody_it": "think."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-12T07:01:38Z",
    "why_it_governs": "CLAUDE.md and ThinkerThinker.md are in the tree and were opened this session; hashes match HEAD.",
    "how_this_build_will_embody_it": "front matter."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-12T07:01:38Z",
    "why_it_governs": "Outside view: a forecast call starts from which committed deals carry a warning.",
    "how_this_build_will_embody_it": "why."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-12T07:01:38Z",
    "why_it_governs": "Holistic: the forecast board reads the same deal rows and limits as the deal board; no new read.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-12T07:01:38Z",
    "why_it_governs": "Workflow: the manager sees the count beside Open closing and hovers for the deal names before opening them.",
    "how_this_build_will_embody_it": "layers."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-12T07:01:38Z",
    "why_it_governs": "Searched adjacent: co-owned deal rows lack signals; they are judged on the facts they carry, never guessed.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-12T07:01:38Z",
    "why_it_governs": "No external config: display only, from data already loaded.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-12T07:01:38Z",
    "why_it_governs": "The gap status is the ground-up audit of the revenue stack against Gong, by area.",
    "how_this_build_will_embody_it": "record."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-12T07:01:38Z",
    "why_it_governs": "warnedDeals takes dealRisk's level as a judge function; the forecast module never re-derives a warning.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "339-346",
    "read_at": "2026-12-12T07:01:38Z",
    "why_it_governs": "Nothing is stored or updated; the board reads replayed deal state.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-12T07:01:38Z",
    "why_it_governs": "Erasure unaffected: deal names and counts only, already on screen.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-12T07:01:38Z",
    "why_it_governs": "Understanding gate unaffected, verdict: no problem surfacing changes in this build.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-12T07:01:38Z",
    "why_it_governs": "Guide-don't-overtake unaffected: no AI behaviour is added; numbers are shown, not acted on.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-12T07:01:38Z",
    "why_it_governs": "A deal without the facts dealRisk needs is shown as no warning rather than guessed.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-12T07:01:38Z",
    "why_it_governs": "Measurement unaffected: warnings are facts a rep can check, not scores.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "450-500",
    "read_at": "2026-12-12T07:01:38Z",
    "why_it_governs": "Checklist run; the founder chose Deals & forecast first through a picker (AMD-013).",
    "how_this_build_will_embody_it": "request."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-12T07:01:38Z",
    "why_it_governs": "Methodology in the working tree governs this build, opened from the tree this session.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-12T07:01:38Z",
    "why_it_governs": "Every section cited in this record and the commit has a session read in this manifest.",
    "how_this_build_will_embody_it": "manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-12T07:01:38Z",
    "why_it_governs": "The new render test fails on the old board (no warning line rendered).",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-12T07:01:38Z",
    "why_it_governs": "Reachable: the forecast board is on the Pipeline page every manager opens.",
    "how_this_build_will_embody_it": "layers."
  },
  {
    "id": "A35",
    "source_file": "ThinkerThinker.md",
    "line_range": "900-919",
    "read_at": "2026-12-12T07:01:38Z",
    "why_it_governs": "Named the reliance: the board trusts the pipeline list to carry each deal's signals.",
    "how_this_build_will_embody_it": "ambiguities."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-12T07:01:38Z",
    "why_it_governs": "'Verified' means npm run check with its exit code, not the scoped vitest runs.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A39",
    "source_file": "ThinkerThinker.md",
    "line_range": "1026-1041",
    "read_at": "2026-12-12T07:01:38Z",
    "why_it_governs": "AI surface unaffected: Ask pipeline receives the same rows plus a category word.",
    "how_this_build_will_embody_it": "scope."
  }
]
```
