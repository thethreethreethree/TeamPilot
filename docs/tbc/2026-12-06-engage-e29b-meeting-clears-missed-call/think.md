---
started_at: 2026-12-06T02:03:35Z
trigger: E29 record finding (1) (docs/tbc/2026-12-06-engage-e29-replies-count-against-quiet): 'Booked call date passed, no call since' ignores a logged meeting held on or after the date.
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - A meeting held (logged by another tool) clears 'Booked call date passed, no call since'

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: 0440 remote_prospects_current gains last_meeting_at (appended after last_reply_at); prospects.ts reads it (ProspectRow.lastMeetingAt required); dealRisk missed_next_call counts it; pipeline client and board types; dealRisk.reply test (+1); Engage build order E29b.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: Close E29's own finding.
- why-this-problem-exists: A deal whose booked call happened as a calendar meeting (logged via F4.7) still read 'Booked call date passed, no call since'.
- record-consulted: dealRisk.missed_next_call: nextCallDate < today and no linked call dated on/after it. 0438's meeting_held is the booked call having happened in another tool. E29 added last_reply_at the same way (appended view column, required ProspectRow field).
- conflicts-with-framework: NONE.
- ambiguities: Only meeting_held clears it; an email or message received doesn't (a reply is not the booked call).

## FOUR-LAYER
1. build-structure: same pattern as E29 — one appended view column, one required row field, one term in dealRisk.
2. operational-effect: meeting on/after the date clears it; an earlier meeting or a reply doesn't. Live probes (rolled back): an email received leaves last_meeting_at null; a meeting sets it; the rep reads it via RLS.
3. composition: every dealRisk consumer (board, pipeline, Ask, daily, drivers) agrees; the warning's words already say 'no call since', and a meeting is that call.
4. UI: no new surface; the warning disappears when it should.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-06T02:04:54Z",
    "why_it_governs": "Understand first: read how missed_next_call is decided before adding a source to it.",
    "how_this_build_will_embody_it": "dealRisk.ts line 123."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-06T02:04:54Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at, after started_at."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-06T02:04:54Z",
    "why_it_governs": "Outside view: a rep who held the meeting from their calendar sees a warning saying they didn't.",
    "how_this_build_will_embody_it": "why."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-06T02:04:54Z",
    "why_it_governs": "Holistic: every dealRisk consumer reads the same verdict; nothing else changes.",
    "how_this_build_will_embody_it": "layers 3."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-06T02:04:54Z",
    "why_it_governs": "Traced the rep's view after a calendar meeting is logged: the board and pipeline drop the missed-call warning on the next load.",
    "how_this_build_will_embody_it": "layers 2-3."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-06T02:04:54Z",
    "why_it_governs": "Proactive: confirmed the cut probe left nothing behind, and named the process lesson.",
    "how_this_build_will_embody_it": "findings (1)."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-06T02:04:54Z",
    "why_it_governs": "No external config; migration applied and probed live.",
    "how_this_build_will_embody_it": "db:apply, probe."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-06T02:04:54Z",
    "why_it_governs": "Ground-up: schema, library, routes, screens.",
    "how_this_build_will_embody_it": "Order of the build."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-06T02:04:54Z",
    "why_it_governs": "quietFires consumes dealRisk's verdict and the same lastContactAt helper; no second copy of the rule.",
    "how_this_build_will_embody_it": "daily.ts."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-12-06T02:04:54Z",
    "why_it_governs": "The view derives last_meeting_at from appended rows; nothing stored or edited.",
    "how_this_build_will_embody_it": "0440."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-06T02:04:54Z",
    "why_it_governs": "A timestamp from rows with no customer words; erasure unchanged.",
    "how_this_build_will_embody_it": "0440 header."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-06T02:04:54Z",
    "why_it_governs": "No problem surfaced by the System.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-06T02:04:54Z",
    "why_it_governs": "Not a System suggestion surface; a recorded fact from the customer's own tool.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-06T02:04:54Z",
    "why_it_governs": "The warning still says what it measures: no call since — a held meeting is that call.",
    "how_this_build_will_embody_it": "riskWords."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-06T02:04:54Z",
    "why_it_governs": "Measurement changed and said: a logged meeting counts as the booked call; a reply doesn't.",
    "how_this_build_will_embody_it": "ambiguities."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-12-06T02:04:54Z",
    "why_it_governs": "Checklist run; no founder decision needed.",
    "how_this_build_will_embody_it": "Same scope pattern."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-06T02:04:54Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-06T02:04:54Z",
    "why_it_governs": "Citations require a session read.",
    "how_this_build_will_embody_it": "Every § and A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-06T02:04:54Z",
    "why_it_governs": "The opt-out and flow-use rules are code with tests that fail without them.",
    "how_this_build_will_embody_it": "Mutation checks in commands."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-06T02:04:54Z",
    "why_it_governs": "Reachable: the new column feeds the board and pipeline warnings people already see.",
    "how_this_build_will_embody_it": "layers."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-06T02:04:54Z",
    "why_it_governs": "'Verified' means npm run check, named.",
    "how_this_build_will_embody_it": "Ran npm run check before commit."
  },
  {
    "id": "A35",
    "source_file": "ThinkerThinker.md",
    "line_range": "900-919",
    "read_at": "2026-12-06T02:04:54Z",
    "why_it_governs": "Named the reliance: E29's pattern (appended column, required field) reused.",
    "how_this_build_will_embody_it": "build-structure."
  },
  {
    "id": "A39",
    "source_file": "ThinkerThinker.md",
    "line_range": "1026-1041",
    "read_at": "2026-12-06T02:04:54Z",
    "why_it_governs": "Not an AI surface; no text from either party is stored.",
    "how_this_build_will_embody_it": "None."
  }
]
```
