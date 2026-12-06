---
started_at: 2026-12-06T00:56:39Z
trigger: Gap recheck 2026-12-03 (docs/audits/2026-12-03-gap-recheck.md:94): F24.7 Flows via API (assign) STILL OPEN | v1/flows GET only; 0378 scopes read/mcp. Gap scan 2026-11-30:306: Read only; no assign/unassign (write scope).
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - Flows API: assign and unassign through a key with the 'flows' scope

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: 0433 api_keys scope 'flows'; publicApi scope type; publicApiFlows.ts (assign/unassign); POST /api/v1/flows; api-keys route accepts 'flows'; ApiKeysPanel checkbox, copy and reference label; apiReference entry; publicApiFlows.test.ts; Engage build order E25.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: Build toward Gong parity (founder goal). The scope follows the founder-approved pattern of 'upload' (0387, picker 2026-11-27): off unless an admin ticks it, one narrow capability [INFERRED: same decision shape, no new kind of risk].
- why-this-problem-exists: A CRM or sequencing tool could read flows and enrolments but not put someone in or take them out, so a company running outreach from another system had to re-key every enrolment in EloState by hand.
- record-consulted: 0378/0387 scopes read/mcp/upload; authenticateApiKey checks the scope, limits and trusted addresses. The read API lists company flows only (is_company). The app's enrol route and the agent use optOut.ts (E24). Unassign in the app is a 'remove' activity at the replayed step (replayEnrolment + applyAction).
- conflicts-with-framework: NONE.
- ambiguities: Company flows only — a person's own flows stay theirs [INFERRED: a key belongs to the company; matches what GET lists]. The contact must be the company's, not necessarily already linked to the deal (same as the app). Actor = the key's maker. Methodology read at read_at.

## FOUR-LAYER
1. build-structure: one more scope in the same gate; the write lives in publicApiFlows.ts next to the read and upload helpers; opt-out and replay are the app's own functions.
2. operational-effect: assign → 201 {id}, as the deal's rep; opted-out → 409; already in → 409; unknown flow/deal/contact → one 404; unassign → 'remove' appended at the current step, ended → 409. Live DB constraint allows 'flows' (read-only probe).
3. composition: an API enrolment is the same row as an app one — it shows on the rep's Today and in step analytics; the read API returns it with its state.
4. UI: 'Also adds people to flows' when making a key; the key list shows its scopes; the reference table lists POST /api/v1/flows as 'also flows'.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-06T00:58:50Z",
    "why_it_governs": "Understand first: read how the inbox counts feedback before exposing it.",
    "how_this_build_will_embody_it": "Record."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-06T00:58:50Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at, after started_at."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-06T00:58:50Z",
    "why_it_governs": "Outside view: a revenue-ops team running outreach from its CRM wants enrolments to flow into EloState without re-keying.",
    "how_this_build_will_embody_it": "Endpoint."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-06T00:58:50Z",
    "why_it_governs": "Holistic: other resources unchanged (publicApi.test 23/23).",
    "how_this_build_will_embody_it": "Suites."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-06T00:58:50Z",
    "why_it_governs": "Four layers checked; listed where keys are made.",
    "how_this_build_will_embody_it": "Panel."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-06T00:58:50Z",
    "why_it_governs": "Proactive: failed read is a 500, never zero; hidden calls excluded and tested.",
    "how_this_build_will_embody_it": "Tests."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-06T00:58:50Z",
    "why_it_governs": "No external config; the migration was applied and probed live.",
    "how_this_build_will_embody_it": "db:apply, probe."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-06T00:58:50Z",
    "why_it_governs": "Ground-up: schema, library, routes, screens.",
    "how_this_build_will_embody_it": "Order of the build."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-06T00:58:50Z",
    "why_it_governs": "Single source: opt-out is optOut.ts; whether 'remove' applies is the app's replay and applyAction, not a copy.",
    "how_this_build_will_embody_it": "publicApiFlows.ts."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-12-06T00:58:50Z",
    "why_it_governs": "Unassign appends a 'remove' activity; nothing is edited or deleted.",
    "how_this_build_will_embody_it": "Insert only."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-06T00:58:50Z",
    "why_it_governs": "No new personal data stored; ids only.",
    "how_this_build_will_embody_it": "0433 header."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-06T00:58:50Z",
    "why_it_governs": "No problem surfaced by the System.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-06T00:58:50Z",
    "why_it_governs": "Guide: steps are the rep's tasks; nothing is sent to a customer by the API.",
    "how_this_build_will_embody_it": "Reference text."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-06T00:58:50Z",
    "why_it_governs": "Honest: untimed pitches say so; times say where they're measured from; a missing time is '—', never 0.",
    "how_this_build_will_embody_it": "UI copy, averageFieldStats test."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-06T00:58:50Z",
    "why_it_governs": "Measurement: each average states how many pitches it rests on.",
    "how_this_build_will_embody_it": "firstQuestionFrom/pitchStartFrom."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-12-06T00:58:50Z",
    "why_it_governs": "Checklist: founder decision recorded (keep word times).",
    "how_this_build_will_embody_it": "Memory + trigger."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-06T00:58:50Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-06T00:58:50Z",
    "why_it_governs": "Citations require a session read.",
    "how_this_build_will_embody_it": "Every § and A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-06T00:58:50Z",
    "why_it_governs": "The opt-out and flow-use rules are code with tests that fail without them.",
    "how_this_build_will_embody_it": "Mutation checks in commands."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-06T00:58:50Z",
    "why_it_governs": "Schema-complete is not built: the scope can be ticked when making a key, and the endpoint is in the reference.",
    "how_this_build_will_embody_it": "Panel + reference."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-06T00:58:50Z",
    "why_it_governs": "'Verified' means npm run check, named.",
    "how_this_build_will_embody_it": "Ran npm run check before commit."
  },
  {
    "id": "A35",
    "source_file": "ThinkerThinker.md",
    "line_range": "900-919",
    "read_at": "2026-12-06T00:58:50Z",
    "why_it_governs": "Named the reliance: re-reading A39 for this build changed the design (residual → fixed).",
    "how_this_build_will_embody_it": "findings (1)."
  },
  {
    "id": "A39",
    "source_file": "ThinkerThinker.md",
    "line_range": "1026-1041",
    "read_at": "2026-12-06T00:58:50Z",
    "why_it_governs": "Rep/customer comes from the recording's speakers plus the read's one rep pick; no per-line guessing.",
    "how_this_build_will_embody_it": "doorConversation returns null without a named rep (tested)."
  }
]
```
