---
started_at: 2026-12-12T06:53:07Z
trigger: Founder 2026-12-12 picker "Deals & forecast (Recommended)" after the Gong screenshot gap status (cdf0c33e0).
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - Gong gaps C-DEAL-10 and C-FCST-16: forecast category on the deal board, pipeline coverage on the forecast board

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: listProspects carries each deal's latest forecast category; the deal board gets a Forecast column, a category filter, a roll-up line by category and a "Commit this quarter" view; saved views accept the filter; forecast.ts gains coverage(); the forecast board shows coverage per person and for the team, and in the CSV.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: Founder 2026-12-12: "it looks like you have missed not one not two, but many essential features"; picker chose Deals & forecast first.
- why-this-problem-exists: [OBSERVED] docs/audits/2026-12-12-gong-screenshot-evidence/GAP-STATUS.md: C-FCST-16 Pipeline coverage MISSING ("No pipeline coverage anywhere"); C-DEAL-10 PARTIAL (category set on the deal panel and totalled on the forecast board, but not a board column, filter or roll-up). The category lived only in forecast_category events read by the forecast route and the deal route; listProspects never read them.
- record-consulted: [OBSERVED] dealCategory.ts latestCategories (0412); forecast route reads the same events; ForecastBoard shows Closed won, Open closing, Commit, Best case, Target, pace.
- conflicts-with-framework: NONE.
- ambiguities: [INFERRED] coverage leaves out deals marked Omitted (their rep took them out of the forecast) and is null once the quarter ends; no benchmark colour is applied because none is on the record.

## FOUR-LAYER
1. build-structure: pure functions (filterDeals, coverage) tested; the read is chunked and paged like the others in listProspects.
2. operational-effect: a manager sees each deal's category on the board, filters by it, and sees coverage beside Open closing.
3. composition: setting a category on the deal panel reloads the board; saved views keep the filter; the CSV carries Coverage.
4. UI: one column, one select, one line, one small figure in an existing cell.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-12T06:53:16Z",
    "why_it_governs": "The gap was diagnosed from the 577-item Gong catalogue checked against code before any line was written.",
    "how_this_build_will_embody_it": "think."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-12T06:53:16Z",
    "why_it_governs": "CLAUDE.md and ThinkerThinker.md are in the tree and were opened this session; hashes match HEAD.",
    "how_this_build_will_embody_it": "front matter."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-12T06:53:16Z",
    "why_it_governs": "Outside view: a sales manager comparing with Gong looks for coverage and a category column first.",
    "how_this_build_will_embody_it": "why."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-12T06:53:16Z",
    "why_it_governs": "Holistic: listProspects feeds the board, the calendar, the day view and Ask; the added read fails the list closed.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-12T06:53:16Z",
    "why_it_governs": "Workflow: set a category on the deal panel, the board reloads and shows it; coverage sits beside Open closing.",
    "how_this_build_will_embody_it": "layers."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-12T06:53:16Z",
    "why_it_governs": "Searched adjacent: saved views validate filters strictly, so the category filter was added to the schema too.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-12T06:53:16Z",
    "why_it_governs": "No external config: everything reads existing tables through the caller's client.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-12T06:53:16Z",
    "why_it_governs": "The gap status is the ground-up audit of the revenue stack against Gong, by area.",
    "how_this_build_will_embody_it": "record."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-12T06:53:16Z",
    "why_it_governs": "The category is latestCategories' verdict and risk stays dealRisk's; neither is re-derived on the board.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "339-346",
    "read_at": "2026-12-12T06:53:16Z",
    "why_it_governs": "The category is read from its append-only events; nothing is stored or updated.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-12T06:53:16Z",
    "why_it_governs": "Erasure unaffected: category reasons are a fixed list, no free text is added.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-12T06:53:16Z",
    "why_it_governs": "Understanding gate unaffected, verdict: no problem surfacing changes in this build.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-12T06:53:16Z",
    "why_it_governs": "Guide-don't-overtake unaffected: no AI behaviour is added; numbers are shown, not acted on.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-12T06:53:16Z",
    "why_it_governs": "Coverage carries no benchmark or colour; the ratio is said as it is, never flattered (rounded down).",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-12T06:53:16Z",
    "why_it_governs": "Coverage is a hard pipeline metric from deal amounts and targets, not agreement with a suggestion.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "450-500",
    "read_at": "2026-12-12T06:53:16Z",
    "why_it_governs": "Checklist run; the founder chose Deals & forecast first through a picker (AMD-013).",
    "how_this_build_will_embody_it": "request."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-12T06:53:16Z",
    "why_it_governs": "Methodology in the working tree governs this build, opened from the tree this session.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-12T06:53:16Z",
    "why_it_governs": "Every section cited in this record and the commit has a session read in this manifest.",
    "how_this_build_will_embody_it": "manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-12T06:53:16Z",
    "why_it_governs": "Guard tests (stage-event readers, recipe keys) were extended, not bypassed: the new raw read must stay category-only.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-12T06:53:16Z",
    "why_it_governs": "Reachable: the category already has a write path (deal panel) and the column reads it; coverage reads existing targets.",
    "how_this_build_will_embody_it": "layers."
  },
  {
    "id": "A35",
    "source_file": "ThinkerThinker.md",
    "line_range": "900-919",
    "read_at": "2026-12-12T06:53:16Z",
    "why_it_governs": "Named the reliance: the board trusts listProspects to carry every deal's latest category.",
    "how_this_build_will_embody_it": "ambiguities."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-12T06:53:16Z",
    "why_it_governs": "'Verified' means npm run check with its exit code, not the scoped vitest runs.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A39",
    "source_file": "ThinkerThinker.md",
    "line_range": "1026-1041",
    "read_at": "2026-12-12T06:53:16Z",
    "why_it_governs": "AI surface unaffected: Ask pipeline receives the same rows plus a category word.",
    "how_this_build_will_embody_it": "scope."
  }
]
```
