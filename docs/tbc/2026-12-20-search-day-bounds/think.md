---
started_at: 2026-12-20T04:38:54Z
trigger: tracker and search review finding 1; standing go-ahead.
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - A call search To date includes that whole day in the company timezone

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: parseCallSearch keeps a day-only from or to as a day, runCallSearch reads it from the company-timezone midnight and to runs through the end of that day, and the search, export and followed-search routes pass the company timezone, with a test of the bounds
- canonical-gate: `npm run check` (with local Postgres 16 on 5433)

## UNDERSTANDING
- request-restated: tracker and search review finding 1, the To date left out the chosen day and days were cut in UTC
- why-this-problem-exists: [OBSERVED] a day was turned into midnight UTC and compared with started_at less than or equal, so to 15 December ended at the start of the 15th
- record-consulted: [OBSERVED] search.ts parseCallSearch and runCallSearch; the search page toQuery; dayOf.ts dayStartInZone; daily.ts companyTimeZone; savedSearchFollow newMatches.
- conflicts-with-framework: NONE.
- ambiguities: [INFERRED] a saved search keeps its days as written, so it reads them in the company timezone when it runs.

## FOUR-LAYER
1. from equal to to finds that whole day
2. the day starts at the company midnight
3. without a timezone the day is the UTC day
4. an exact time is still inclusive

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-20T04:38:54Z",
    "why_it_governs": "The gap was diagnosed from the 577-item Gong catalogue checked against code before any line was written.",
    "how_this_build_will_embody_it": "think."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-20T04:38:54Z",
    "why_it_governs": "CLAUDE.md and ThinkerThinker.md are in the tree and were opened this session; hashes match HEAD.",
    "how_this_build_will_embody_it": "front matter."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-20T04:38:54Z",
    "why_it_governs": "Outside view: a team that tracks its own questions per deal (budget approved, go-live date) has nowhere to put them but free-text notes; typed fields can be filtered and checked.",
    "how_this_build_will_embody_it": "why."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-20T04:38:54Z",
    "why_it_governs": "Holistic: traced the deal panel, the Board settings row, Ask's deal record (person-set values only) and both erasure paths; the playbook path is untouched.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-20T04:38:54Z",
    "why_it_governs": "Workflow: a manager searches calls from 15 December to 15 December and sees every call made that day where the company is",
    "how_this_build_will_embody_it": "layers."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-20T04:38:54Z",
    "why_it_governs": "Searched adjacent: dayStartInZone, companyTimeZone, the saved-search follow count, the CSV export audit, the tracker date window",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-20T04:38:54Z",
    "why_it_governs": "No external config: uses the existing LLM provider and env; no cron, webhook or dashboard setting.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-20T04:38:54Z",
    "why_it_governs": "The gap status is the ground-up audit of the revenue stack against Gong, by area.",
    "how_this_build_will_embody_it": "record."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-20T04:38:54Z",
    "why_it_governs": "State rules are playbook.ts nextState, consumed by replayFields; parseFieldList mirrors rss_valid_ai_fields term for term, both tested.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "339-346",
    "read_at": "2026-12-20T04:38:54Z",
    "why_it_governs": "Append-only: both new tables refuse update and delete except under erasure; the current value is a replay of actions.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-20T04:38:54Z",
    "why_it_governs": "Erasure: a deal renamed by erasure has text values and cites blanked by trigger (0464's reach); yes/no, number, date and choice stay.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-20T04:38:54Z",
    "why_it_governs": "Understanding gate unaffected, verdict: no problem surfacing changes in this build.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-20T04:38:54Z",
    "why_it_governs": "Guide-don't-overtake: the AI's answer is evidence beside the field, never over a person's value; the rep sets and validates.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-20T04:38:54Z",
    "why_it_governs": "One new AI call on click (rss_deal_fields), controlExempt like the deal review it sits beside, labelled AI fields on deals.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-20T04:38:54Z",
    "why_it_governs": "Measurement unaffected: field values are deal facts, not scores of anyone; no metric reads them yet.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "450-500",
    "read_at": "2026-12-20T04:38:54Z",
    "why_it_governs": "Checklist run; the founder chose the Custom AI fields batch through a picker (AMD-013).",
    "how_this_build_will_embody_it": "request."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-20T04:38:54Z",
    "why_it_governs": "Methodology in the working tree governs this build, opened from the tree this session.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-20T04:38:54Z",
    "why_it_governs": "Every section cited in this record and the commit has a session read in this manifest.",
    "how_this_build_will_embody_it": "manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-20T04:38:54Z",
    "why_it_governs": "The 0470 claim: without the type term in the insert policy a value of the wrong type is accepted and it fails; erasure checks both blank and keep.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-20T04:38:54Z",
    "why_it_governs": "Reachable: Board, AI fields button (managers); every deal panel, Playbook tab, AI fields section.",
    "how_this_build_will_embody_it": "layers."
  },
  {
    "id": "A35",
    "source_file": "ThinkerThinker.md",
    "line_range": "900-919",
    "read_at": "2026-12-20T04:38:54Z",
    "why_it_governs": "Named the reliance: answers come only from calls (the latest 5, 900 lines); emails and CRM are not read, and no CRM write-back exists.",
    "how_this_build_will_embody_it": "ambiguities."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-20T04:38:54Z",
    "why_it_governs": "'Verified' means npm run check with its exit code, not the scoped vitest runs.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A39",
    "source_file": "ThinkerThinker.md",
    "line_range": "1026-1041",
    "read_at": "2026-12-20T04:38:54Z",
    "why_it_governs": "AI surface: one new prompt, fenced with CONVERSATION_IS_DATA; a live check on synthetic data returned cited typed answers and nulls where unsaid.",
    "how_this_build_will_embody_it": "scope."
  }
]
```
