---
started_at: 2026-12-12T09:57:02Z
trigger: Founder 2026-12-12 picker "Deals & forecast (Recommended)"; second item of the Engage composer batch.
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - Gong gap C-ENG-18: an email template and snippet library with merge fields (0466)

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: 0466 email_templates append-only with an editable-check helper; engage/templates route; EngageTemplates library; today.ts merge values; RemoteEngage Templates tab and step pickers with subject; rls-audit allowlist; sql-harness claim.
- canonical-gate: `npm run check` (with local Postgres 16 on 5433)

## UNDERSTANDING
- request-restated: Founder picker 2026-12-12 "Engage composer (Recommended)": the template and snippet library.
- why-this-problem-exists: [OBSERVED] GAP-STATUS.md C-ENG-18 MISSING: flows carry step text but a rep has no reusable templates or snippets.
- record-consulted: [OBSERVED] flows.ts fillTemplate and its merge fields; 0377 company flows manager rule; today.ts step items; 0464 definer helper pattern.
- conflicts-with-framework: NONE.
- ambiguities: [INFERRED] company templates are a manager choice, as company flows are.

## FOUR-LAYER
1. build-structure: one append-only table, a view of current versions, a definer helper against policy recursion.
2. operational-effect: a rep fills a step email from a template in one pick, merge fields filled for that person.
3. composition: the filled draft goes to the same mail link and Copy the step already had.
4. UI: a library list with Company and Mine labels, merge-field buttons, two selects on the step.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-12T09:57:04Z",
    "why_it_governs": "The gap was diagnosed from the 577-item Gong catalogue checked against code before any line was written.",
    "how_this_build_will_embody_it": "think."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-12T09:57:04Z",
    "why_it_governs": "CLAUDE.md and ThinkerThinker.md are in the tree and were opened this session; hashes match HEAD.",
    "how_this_build_will_embody_it": "front matter."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-12T09:57:04Z",
    "why_it_governs": "Outside view: a rep who rewrites the same email every day loses time; Gong keeps templates and blocks with merge fields beside the composer.",
    "how_this_build_will_embody_it": "why."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-12T09:57:04Z",
    "why_it_governs": "Holistic: templates fill through fillTemplate from flows, the same merge fields flows use; nothing new sends mail.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-12T09:57:04Z",
    "why_it_governs": "Workflow: make in Engage Templates; pick a template or add a snippet on a Today step; the subject and text fill for that person and open in email.",
    "how_this_build_will_embody_it": "layers."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-12T09:57:04Z",
    "why_it_governs": "Searched adjacent: the Today mail link had no subject; it now carries the edited subject.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-12T09:57:04Z",
    "why_it_governs": "No external config: display only, from data already loaded.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-12T09:57:04Z",
    "why_it_governs": "The gap status is the ground-up audit of the revenue stack against Gong, by area.",
    "how_this_build_will_embody_it": "record."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-12T09:57:04Z",
    "why_it_governs": "The insert policy is the authority on who may write; the route maps 42501 to words and does not pre-check roles.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "339-346",
    "read_at": "2026-12-12T09:57:04Z",
    "why_it_governs": "Append-only: each change is a version row; a removed row takes a template off; update and delete are rules that do nothing.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-12T09:57:04Z",
    "why_it_governs": "Templates are reusable text, not customer notes; the editor asks to keep customer details out; not read by erasure.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-12T09:57:04Z",
    "why_it_governs": "Understanding gate unaffected, verdict: no problem surfacing changes in this build.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-12T09:57:04Z",
    "why_it_governs": "Guide-don't-overtake unaffected: no AI behaviour is added; numbers are shown, not acted on.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-12T09:57:04Z",
    "why_it_governs": "A failed template read is said in words, never shown as an empty library.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-12T09:57:04Z",
    "why_it_governs": "Measurement unaffected: warnings are facts a rep can check, not scores.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "450-500",
    "read_at": "2026-12-12T09:57:04Z",
    "why_it_governs": "Checklist run; the founder chose Deals & forecast first through a picker (AMD-013).",
    "how_this_build_will_embody_it": "request."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-12T09:57:04Z",
    "why_it_governs": "Methodology in the working tree governs this build, opened from the tree this session.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-12T09:57:04Z",
    "why_it_governs": "Every section cited in this record and the commit has a session read in this manifest.",
    "how_this_build_will_embody_it": "manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-12T09:57:04Z",
    "why_it_governs": "The 0466 claim: without 0466 the table does not exist, so its first insert fails.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-12T09:57:04Z",
    "why_it_governs": "Reachable: Engage Templates tab; Use a template and Add a snippet selects on each Today step.",
    "how_this_build_will_embody_it": "layers."
  },
  {
    "id": "A35",
    "source_file": "ThinkerThinker.md",
    "line_range": "900-919",
    "read_at": "2026-12-12T09:57:04Z",
    "why_it_governs": "Named the reliance: is_sales_coach_manager decides who makes company templates, as with company flows (0377).",
    "how_this_build_will_embody_it": "ambiguities."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-12T09:57:04Z",
    "why_it_governs": "'Verified' means npm run check with its exit code, not the scoped vitest runs.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A39",
    "source_file": "ThinkerThinker.md",
    "line_range": "1026-1041",
    "read_at": "2026-12-12T09:57:04Z",
    "why_it_governs": "AI surface unaffected: notes are not sent to any AI call.",
    "how_this_build_will_embody_it": "scope."
  }
]
```
