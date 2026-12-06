---
started_at: 2026-12-06T02:10:14Z
trigger: E28 composition check: the MCP get_deal tool (what AI assistants read about a deal) didn't show emails, messages or meetings logged on the deal, nor the last reply / last meeting the warnings now use.
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - AI assistants see a deal's logged activities

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: mcpTools get_deal: reads deal_activities (company-pinned, newest 20) and returns {what, at, from}; deal facts add last_reply_at/last_meeting_at; tool description updated; mcp.test +1; Engage build order E28d.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: Keep every surface that describes a deal in step with E28/E29: the board, the panel, the read API and now the assistant tool.
- why-this-problem-exists: An assistant asked 'what's happening on this deal' would say nobody has replied when the customer emailed yesterday — the board would disagree with the assistant.
- record-consulted: get_deal already ran three company-pinned reads (deal, calls, notes) through dealInCompany; a failed read returns a tool error, never partial facts.
- conflicts-with-framework: NONE.
- ambiguities: 20 newest is the cap (same order of size as the calls list); hash and actor stay inside.

## FOUR-LAYER
1. build-structure: one more query in the existing Promise.all; wording from the shared activityWord.
2. operational-effect: get_deal returns activities in words with direction (sent vs received) and source; a failed read is a tool error.
3. composition: same reply/meeting facts as dealRisk, board, panel and read API.
4. UI: none; tool description says what it returns.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-06T02:12:05Z",
    "why_it_governs": "Understand first: read get_deal's existing reads and error rule before adding one.",
    "how_this_build_will_embody_it": "mcpTools.ts."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-06T02:12:05Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at, after started_at."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-06T02:12:05Z",
    "why_it_governs": "Outside view: an assistant answering about a deal must not contradict the board the rep sees.",
    "how_this_build_will_embody_it": "why."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-06T02:12:05Z",
    "why_it_governs": "Holistic: get_deal output gains fields; none removed, so existing assistants keep working.",
    "how_this_build_will_embody_it": "mcpTools.ts."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-06T02:12:05Z",
    "why_it_governs": "Traced: a tool logs an email, the rep asks their assistant about the deal, the assistant reports it.",
    "how_this_build_will_embody_it": "test."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-06T02:12:05Z",
    "why_it_governs": "Proactive: checked the other deal surfaces; all now carry activities (panel, account, read API, MCP).",
    "how_this_build_will_embody_it": "E28b, E28c, E28d."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-06T02:12:05Z",
    "why_it_governs": "No external config; no migration.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-06T02:12:05Z",
    "why_it_governs": "Ground-up: schema, library, routes, screens.",
    "how_this_build_will_embody_it": "Order of the build."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-06T02:12:05Z",
    "why_it_governs": "Company comes from the MCP key's verdict; the deal is pinned by dealInCompany, consumed, not re-derived.",
    "how_this_build_will_embody_it": "mcpTools.ts."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-12-06T02:12:05Z",
    "why_it_governs": "Read-only over appended rows.",
    "how_this_build_will_embody_it": "mcpTools.ts."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-06T02:12:05Z",
    "why_it_governs": "Serves facts with no customer words; erasure unchanged.",
    "how_this_build_will_embody_it": "0438 header."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-06T02:12:05Z",
    "why_it_governs": "No problem surfaced by the System.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-06T02:12:05Z",
    "why_it_governs": "Not a System suggestion surface; a recorded fact from the customer's own tool.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-06T02:12:05Z",
    "why_it_governs": "A failed activities read is a tool error, never an empty list that looks like no contact.",
    "how_this_build_will_embody_it": "acts.error check."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-06T02:12:05Z",
    "why_it_governs": "The assistant sees the same reply and meeting facts the quiet warning measures from.",
    "how_this_build_will_embody_it": "dealInCompany select."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-12-06T02:12:05Z",
    "why_it_governs": "Checklist run; no founder decision needed.",
    "how_this_build_will_embody_it": "Same scope pattern."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-06T02:12:05Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-06T02:12:05Z",
    "why_it_governs": "Citations require a session read.",
    "how_this_build_will_embody_it": "Every § and A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-06T02:12:05Z",
    "why_it_governs": "The company pin is asserted in the test, so dropping it fails.",
    "how_this_build_will_embody_it": "mcp.test."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-06T02:12:05Z",
    "why_it_governs": "Reachable: the tool is listed by tools/list to every MCP client.",
    "how_this_build_will_embody_it": "mcpTools."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-06T02:12:05Z",
    "why_it_governs": "'Verified' means npm run check, named.",
    "how_this_build_will_embody_it": "Ran npm run check before commit."
  },
  {
    "id": "A35",
    "source_file": "ThinkerThinker.md",
    "line_range": "900-919",
    "read_at": "2026-12-06T02:12:05Z",
    "why_it_governs": "Named the reliance: dealInCompany's company pin and activityWord's wording.",
    "how_this_build_will_embody_it": "build-structure."
  },
  {
    "id": "A39",
    "source_file": "ThinkerThinker.md",
    "line_range": "1026-1041",
    "read_at": "2026-12-06T02:12:05Z",
    "why_it_governs": "An AI surface: direction (sent vs received) travels as data in 'what', so the assistant knows who acted instead of guessing.",
    "how_this_build_will_embody_it": "ACTIVITY_WORD."
  }
]
```
