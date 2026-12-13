---
started_at: 2026-12-13T00:00:57Z
trigger: Founder 2026-12-13 picker "AI fields on the Board"; C-AI-09 with C-AI-20.
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - Gong gap C-AI-09 composed: AI fields as Board columns and filters, and an agent action that fills them

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: aiFields board helpers; dealBoard column and filter; ai-fields/board route; DealBoard columns and filter; deal-views aiField; 0471 fields action; agents.ts; Engage editor; harness claim; tests.
- canonical-gate: `npm run check` (with local Postgres 16 on 5433)

## UNDERSTANDING
- request-restated: Founder picker 2026-12-13 "AI fields on the Board": columns, filters, and an agent action so fields fill themselves.
- why-this-problem-exists: [OBSERVED] GAP-STATUS C-AI-09 row for 885ba4be4: no board column or filter by field yet.
- record-consulted: [OBSERVED] 0373, 0409, 0442, 0457, 0464; playbook.ts; playbookReview.ts; the playbook routes; DealPlaybook.tsx; DealBoard.tsx; dealRecord.ts.
- conflicts-with-framework: NONE.
- ambiguities: [INFERRED] a type change starts the field fresh (old rows ignored by type), and a removed choice is shown marked rather than hidden.

## FOUR-LAYER
1. build-structure: one read route for the board; pure cell and match helpers; the run reused by the agent action.
2. operational-effect: columns show each deal's value; the filter keeps exactly the matching deals; the action fills as the owner.
3. composition: saved views keep the field filter; hidden calls drop answers on the board too; old agents stay valid.
4. UI: AI answers in italics, validated with a tick; a failed read says so and the board still shows.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-13T00:00:59Z",
    "why_it_governs": "The gap was diagnosed from the 577-item Gong catalogue checked against code before any line was written.",
    "how_this_build_will_embody_it": "think."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-13T00:00:59Z",
    "why_it_governs": "CLAUDE.md and ThinkerThinker.md are in the tree and were opened this session; hashes match HEAD.",
    "how_this_build_will_embody_it": "front matter."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-13T00:00:59Z",
    "why_it_governs": "Outside view: a team that tracks its own questions per deal (budget approved, go-live date) has nowhere to put them but free-text notes; typed fields can be filtered and checked.",
    "how_this_build_will_embody_it": "why."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-13T00:00:59Z",
    "why_it_governs": "Holistic: traced the deal panel, the Board settings row, Ask's deal record (person-set values only) and both erasure paths; the playbook path is untouched.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-13T00:00:59Z",
    "why_it_governs": "Workflow: a manager filters the Board to Budget approved = No, saves the view; an agent fills the fields when a call is linked.",
    "how_this_build_will_embody_it": "layers."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-13T00:00:59Z",
    "why_it_governs": "Searched adjacent: a saved view stores its filters, so a text field's filter key is (set) only, never the customer's words; deal-views refuses any other key.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-13T00:00:59Z",
    "why_it_governs": "No external config: uses the existing LLM provider and env; no cron, webhook or dashboard setting.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-13T00:00:59Z",
    "why_it_governs": "The gap status is the ground-up audit of the revenue stack against Gong, by area.",
    "how_this_build_will_embody_it": "record."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-13T00:00:59Z",
    "why_it_governs": "State rules are playbook.ts nextState, consumed by replayFields; parseFieldList mirrors rss_valid_ai_fields term for term, both tested.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "339-346",
    "read_at": "2026-12-13T00:00:59Z",
    "why_it_governs": "Append-only: both new tables refuse update and delete except under erasure; the current value is a replay of actions.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-13T00:00:59Z",
    "why_it_governs": "Erasure: a deal renamed by erasure has text values and cites blanked by trigger (0464's reach); yes/no, number, date and choice stay.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-13T00:00:59Z",
    "why_it_governs": "Understanding gate unaffected, verdict: no problem surfacing changes in this build.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-13T00:00:59Z",
    "why_it_governs": "Guide-don't-overtake: the AI's answer is evidence beside the field, never over a person's value; the rep sets and validates.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-13T00:00:59Z",
    "why_it_governs": "One new AI call on click (rss_deal_fields), controlExempt like the deal review it sits beside, labelled AI fields on deals.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-13T00:00:59Z",
    "why_it_governs": "Measurement unaffected: field values are deal facts, not scores of anyone; no metric reads them yet.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "450-500",
    "read_at": "2026-12-13T00:00:59Z",
    "why_it_governs": "Checklist run; the founder chose the Custom AI fields batch through a picker (AMD-013).",
    "how_this_build_will_embody_it": "request."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-13T00:00:59Z",
    "why_it_governs": "Methodology in the working tree governs this build, opened from the tree this session.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-13T00:00:59Z",
    "why_it_governs": "Every section cited in this record and the commit has a session read in this manifest.",
    "how_this_build_will_embody_it": "manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-13T00:00:59Z",
    "why_it_governs": "The 0470 claim: without the type term in the insert policy a value of the wrong type is accepted and it fails; erasure checks both blank and keep.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-13T00:00:59Z",
    "why_it_governs": "Reachable: Board, AI fields button (managers); every deal panel, Playbook tab, AI fields section.",
    "how_this_build_will_embody_it": "layers."
  },
  {
    "id": "A35",
    "source_file": "ThinkerThinker.md",
    "line_range": "900-919",
    "read_at": "2026-12-13T00:00:59Z",
    "why_it_governs": "Named the reliance: answers come only from calls (the latest 5, 900 lines); emails and CRM are not read, and no CRM write-back exists.",
    "how_this_build_will_embody_it": "ambiguities."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-13T00:00:59Z",
    "why_it_governs": "'Verified' means npm run check with its exit code, not the scoped vitest runs.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A39",
    "source_file": "ThinkerThinker.md",
    "line_range": "1026-1041",
    "read_at": "2026-12-13T00:00:59Z",
    "why_it_governs": "AI surface: one new prompt, fenced with CONVERSATION_IS_DATA; a live check on synthetic data returned cited typed answers and nulls where unsaid.",
    "how_this_build_will_embody_it": "scope."
  }
]
```
