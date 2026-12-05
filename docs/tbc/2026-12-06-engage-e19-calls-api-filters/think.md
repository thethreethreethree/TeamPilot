---
started_at: 2026-12-05T23:19:40Z
trigger: Gap recheck 2026-12-03 (docs/audits/2026-12-03-gap-recheck.md:107): F31.1 Calls API STILL OPEN - no date or participant filters, no get-one.
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - Calls API: filter the list by time and rep, and read one call

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: publicApiRead.ts callFilters + readCall; /api/v1/calls/[id] GET; ApiKeysPanel help text; publicApi tests; Engage build order E19.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: Build toward Gong parity (founder goal); F31.1 is an open row with no external dependency and no founder decision.
- why-this-problem-exists: An outside tool syncing calls had to page through every call the company ever had and could not fetch one call it was told about; transcripts stay out on purpose (existing rule).
- record-consulted: GET /api/v1/calls lists newest first, company-pinned, hidden calls left out (OUTSIDE_READER), no transcripts. remote_prospect_calls holds one deal link per call (unique session_id). session_interaction_stats has one row per transcript version; the stats endpoint uses the latest.
- conflicts-with-framework: NONE.
- ambiguities: Gong's own filter names are not copied; since/until/repId are ours. until is exclusive. A hidden, unknown or other-company call all answer the same 404 so the API never says a hidden call exists [INFERRED from the existing hide rule]. Methodology read at read_at.

## FOUR-LAYER
1. build-structure: filters and get-one live beside the list in publicApiRead.ts, same gate, usage log and company pin; no schema change.
2. operational-effect: since/until/repId narrow the list; a bad value is a 400 with the reason, never silently ignored; one call returns metadata, deal and latest talk numbers.
3. composition: the hide rule is the same hiddenInCompanyFrom verdict the list uses (§2.2); paging and 'more' unchanged.
4. UI: Settings -> API keys text names the filters and the one-call address.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-05T23:24:00Z",
    "why_it_governs": "Understand first: read the list route, the hide rule and the deal-link and stats tables before adding to them.",
    "how_this_build_will_embody_it": "Record."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-05T23:24:00Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at, after started_at."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-05T23:24:00Z",
    "why_it_governs": "Outside view: an integrator syncing calls needs 'since my last sync' and 'tell me about this one call'.",
    "how_this_build_will_embody_it": "since/until, get-one."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-05T23:24:00Z",
    "why_it_governs": "Holistic: list without filters unchanged (tested); upload POST, finalize and MCP untouched.",
    "how_this_build_will_embody_it": "No-filter test."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-05T23:24:00Z",
    "why_it_governs": "Four layers checked; Settings text names the new reads.",
    "how_this_build_will_embody_it": "ApiKeysPanel."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-05T23:24:00Z",
    "why_it_governs": "Proactive: bad filters refused loudly instead of ignored; a hidden call cannot be probed by id.",
    "how_this_build_will_embody_it": "400s, identical 404."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-05T23:24:00Z",
    "why_it_governs": "No external config involved.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-05T23:24:00Z",
    "why_it_governs": "Ground-up: schema, library, routes, screens.",
    "how_this_build_will_embody_it": "Order of the build."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-05T23:24:00Z",
    "why_it_governs": "Consume the verdict: the hidden set comes from hiddenInCompanyFrom, the same authority the list uses.",
    "how_this_build_will_embody_it": "readCall."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-12-05T23:24:00Z",
    "why_it_governs": "The guard replays the appended attempt/result events; nothing is edited.",
    "how_this_build_will_embody_it": "Read of events, no update."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-05T23:24:00Z",
    "why_it_governs": "Erasure deletes recordings; the player must not resurrect one.",
    "how_this_build_will_embody_it": "Signing fails on a deleted object -> null -> no player (tested)."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-05T23:24:00Z",
    "why_it_governs": "No problem surfaced by the System.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-05T23:24:00Z",
    "why_it_governs": "Guide: counts and times, no verdicts or targets.",
    "how_this_build_will_embody_it": "DoorAverages copy."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-05T23:24:00Z",
    "why_it_governs": "Honest: untimed pitches say so; times say where they're measured from; a missing time is '—', never 0.",
    "how_this_build_will_embody_it": "UI copy, averageFieldStats test."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-05T23:24:00Z",
    "why_it_governs": "Measurement: each average states how many pitches it rests on.",
    "how_this_build_will_embody_it": "firstQuestionFrom/pitchStartFrom."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-12-05T23:24:00Z",
    "why_it_governs": "Checklist: founder decision recorded (keep word times).",
    "how_this_build_will_embody_it": "Memory + trigger."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-05T23:24:00Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-05T23:24:00Z",
    "why_it_governs": "Citations require a session read.",
    "how_this_build_will_embody_it": "Every § and A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-05T23:24:00Z",
    "why_it_governs": "The bound is code with a test that fails without it.",
    "how_this_build_will_embody_it": "Mutation check recorded in commands."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-05T23:24:00Z",
    "why_it_governs": "A backfill run only from a local script is not part of the product.",
    "how_this_build_will_embody_it": "Wired into the pitch cron (invariant:audit enforced it)."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-05T23:24:00Z",
    "why_it_governs": "'Verified' means npm run check, named.",
    "how_this_build_will_embody_it": "Ran npm run check before commit."
  },
  {
    "id": "A35",
    "source_file": "ThinkerThinker.md",
    "line_range": "900-919",
    "read_at": "2026-12-05T23:24:00Z",
    "why_it_governs": "Named the reliance: re-reading A39 for this build changed the design (residual → fixed).",
    "how_this_build_will_embody_it": "findings (1)."
  },
  {
    "id": "A39",
    "source_file": "ThinkerThinker.md",
    "line_range": "1026-1041",
    "read_at": "2026-12-05T23:24:00Z",
    "why_it_governs": "Rep/customer comes from the recording's speakers plus the read's one rep pick; no per-line guessing.",
    "how_this_build_will_embody_it": "doorConversation returns null without a named rep (tested)."
  }
]
```
