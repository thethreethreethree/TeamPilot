---
started_at: 2026-12-06T01:19:44Z
trigger: Gap recheck 2026-12-03 (docs/audits/2026-12-03-gap-recheck.md:109): F31.4 Meetings API STILL OPEN | v1 write is call upload only. Gap scan 2026-11-30:371: v1 write endpoint for a deal's booked next call. Deps a write key scope.
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - Meetings API: book a deal's next call through a key with the 'meetings' scope

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: 0435 api_keys scope 'meetings'; publicApi scope type; publicApiMeetings.ts; POST /api/v1/meetings; api-keys route accepts 'meetings'; ApiKeysPanel checkbox, copy and label; apiReference entry; publicApiMeetings.test.ts; Engage build order E26.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: Build toward Gong parity (founder goal). Same narrow, off-by-default scope pattern as 'upload' (founder picker 2026-11-27) and 'flows' (E25) [INFERRED: same decision shape].
- why-this-problem-exists: A calendar or scheduling tool that books the next meeting couldn't tell EloState, so deals showed 'No next call booked' (dealRisk) and the 'next call tomorrow' agents never fired for meetings booked outside the app.
- record-consulted: The pipeline writes a deal's next call as a 'next_call' remote_prospect_events row (0303; 0325 adds the rep's local HH:MM), checked by eventValue (a real date only). remote_prospects_current reads the latest. The app's set path has no side effects for next_call (only stage runs agents).
- conflicts-with-framework: NONE.
- ambiguities: Date null clears the next call, as in the app. The deal may be in any status, as in the app. Methodology read at read_at.

## FOUR-LAYER
1. build-structure: one more scope in the same gate; the value check is the app's eventValue, not a copy.
2. operational-effect: {dealId, date, time?} → 200 {ok, nextCall}; a non-date (2026-02-31), bad time, time without date → 400; another company's deal → 404; failed read → 500, nothing written. Live constraint allows 'meetings' (read-only probe).
3. composition: the event is the same one the pipeline writes, so deal risk, the board's next-call column, the nightly 'next call tomorrow' agent trigger and the public deals API all see it.
4. UI: 'Also books next calls' when making a key; listed in the reference as 'also meetings'.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-06T01:21:24Z",
    "why_it_governs": "Understand first: read how the inbox counts feedback before exposing it.",
    "how_this_build_will_embody_it": "Record."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-06T01:21:24Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at, after started_at."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-06T01:21:24Z",
    "why_it_governs": "Outside view: a team booking meetings in a scheduling tool wants deals to show the booked call without re-typing it.",
    "how_this_build_will_embody_it": "Endpoint."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-06T01:21:24Z",
    "why_it_governs": "Holistic: other resources unchanged (publicApi.test 23/23).",
    "how_this_build_will_embody_it": "Suites."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-06T01:21:24Z",
    "why_it_governs": "Four layers checked; listed where keys are made.",
    "how_this_build_will_embody_it": "Panel."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-06T01:21:24Z",
    "why_it_governs": "Proactive: failed read is a 500, never zero; hidden calls excluded and tested.",
    "how_this_build_will_embody_it": "Tests."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-06T01:21:24Z",
    "why_it_governs": "No external config; the migration was applied and probed live.",
    "how_this_build_will_embody_it": "db:apply, probe."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-06T01:21:24Z",
    "why_it_governs": "Ground-up: schema, library, routes, screens.",
    "how_this_build_will_embody_it": "Order of the build."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-06T01:21:24Z",
    "why_it_governs": "The value check is the app's eventValue, consumed, not re-derived.",
    "how_this_build_will_embody_it": "publicApiMeetings.ts."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-12-06T01:21:24Z",
    "why_it_governs": "A next call is an appended event; nothing is edited.",
    "how_this_build_will_embody_it": "Insert only."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-06T01:21:24Z",
    "why_it_governs": "A date and time only; erasure unchanged.",
    "how_this_build_will_embody_it": "0435 header."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-06T01:21:24Z",
    "why_it_governs": "No problem surfaced by the System.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-06T01:21:24Z",
    "why_it_governs": "Not a System suggestion surface; a recorded fact from the customer's own tool.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-06T01:21:24Z",
    "why_it_governs": "Honest: untimed pitches say so; times say where they're measured from; a missing time is '—', never 0.",
    "how_this_build_will_embody_it": "UI copy, averageFieldStats test."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-06T01:21:24Z",
    "why_it_governs": "Measurement: each average states how many pitches it rests on.",
    "how_this_build_will_embody_it": "firstQuestionFrom/pitchStartFrom."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-12-06T01:21:24Z",
    "why_it_governs": "Checklist: founder decision recorded (keep word times).",
    "how_this_build_will_embody_it": "Memory + trigger."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-06T01:21:24Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-06T01:21:24Z",
    "why_it_governs": "Citations require a session read.",
    "how_this_build_will_embody_it": "Every § and A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-06T01:21:24Z",
    "why_it_governs": "The opt-out and flow-use rules are code with tests that fail without them.",
    "how_this_build_will_embody_it": "Mutation checks in commands."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-06T01:21:24Z",
    "why_it_governs": "Schema-complete is not built: the scope can be ticked, the endpoint is in the reference, and existing screens read the event.",
    "how_this_build_will_embody_it": "Panel + reference."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-06T01:21:24Z",
    "why_it_governs": "'Verified' means npm run check, named.",
    "how_this_build_will_embody_it": "Ran npm run check before commit."
  },
  {
    "id": "A35",
    "source_file": "ThinkerThinker.md",
    "line_range": "900-919",
    "read_at": "2026-12-06T01:21:24Z",
    "why_it_governs": "Named the reliance: re-reading A39 for this build changed the design (residual → fixed).",
    "how_this_build_will_embody_it": "findings (1)."
  },
  {
    "id": "A39",
    "source_file": "ThinkerThinker.md",
    "line_range": "1026-1041",
    "read_at": "2026-12-06T01:21:24Z",
    "why_it_governs": "Rep/customer comes from the recording's speakers plus the read's one rep pick; no per-line guessing.",
    "how_this_build_will_embody_it": "doorConversation returns null without a named rep (tested)."
  }
]
```
