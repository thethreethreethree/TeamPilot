---
started_at: 2026-12-06T00:08:40Z
trigger: Gap recheck 2026-12-03 (docs/audits/2026-12-03-gap-recheck.md:119): F34.2 API reference docs STILL OPEN - none.
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - API reference - every public endpoint listed in Settings, tested against the route files

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: apiReference.ts (14 endpoints + rules); apiReference.test.ts drift gate (code <-> list, both directions); ApiKeysPanel collapsible reference table; panel render test; Engage build order E21.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: Build toward Gong parity (founder goal); F34.2 needs no external config and no founder decision.
- why-this-problem-exists: An integrator with a key had a paragraph naming resources but no list of endpoints, parameters, scopes or limits; filters added today (E19) were otherwise undiscoverable.
- record-consulted: 14 endpoint+method pairs under src/app/api/v1 (13 route files; calls has GET and POST). Paging is ?limit 1-100 / ?page; stats takes ?days 7|30|90; audit pages by ?before; upload is multipart or JSON signed upload with Idempotency-Key; finalize takes {path}.
- conflicts-with-framework: NONE.
- ambiguities: The reference is in-app (admins only, beside the keys) rather than a public page - keys are only made there [INFERRED]. MCP tools are described in the panel already and are not listed here. Methodology read at read_at.

## FOUR-LAYER
1. build-structure: one data list, rendered by the panel; a test derives endpoints from the route files so the list can't drift.
2. operational-effect: an admin sees every endpoint with its key scope, what it returns and its parameters, plus the limits and status codes.
3. composition: sits inside the API keys panel next to making a key; hidden with the panel for non-admins.
4. UI: a collapsed 'API reference (14 endpoints)' so the panel stays short.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-06T00:10:00Z",
    "why_it_governs": "Understand first: read every v1 route's methods and parameters before listing them.",
    "how_this_build_will_embody_it": "Record."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-06T00:10:00Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at, after started_at."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-06T00:10:00Z",
    "why_it_governs": "Outside view: an integrator needs the endpoint list, parameters and limits in one place.",
    "how_this_build_will_embody_it": "Reference table."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-06T00:10:00Z",
    "why_it_governs": "Holistic: no route behaviour changed; the panel's other parts unchanged (render tests).",
    "how_this_build_will_embody_it": "ApiKeysPanel tests."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-06T00:10:00Z",
    "why_it_governs": "Four layers checked; collapsed by default.",
    "how_this_build_will_embody_it": "Panel."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-06T00:10:00Z",
    "why_it_governs": "Proactive: a drift gate instead of a doc that ages.",
    "how_this_build_will_embody_it": "apiReference.test.ts."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-06T00:10:00Z",
    "why_it_governs": "No external config involved.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-06T00:10:00Z",
    "why_it_governs": "Ground-up: schema, library, routes, screens.",
    "how_this_build_will_embody_it": "Order of the build."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-06T00:10:00Z",
    "why_it_governs": "One source: the list is the reference; the test reads the routes rather than a second copy.",
    "how_this_build_will_embody_it": "Drift gate."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-12-06T00:10:00Z",
    "why_it_governs": "The guard replays the appended attempt/result events; nothing is edited.",
    "how_this_build_will_embody_it": "Read of events, no update."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-06T00:10:00Z",
    "why_it_governs": "No customer data involved.",
    "how_this_build_will_embody_it": "Static text."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-06T00:10:00Z",
    "why_it_governs": "No problem surfaced by the System.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-06T00:10:00Z",
    "why_it_governs": "Guide: counts and times, no verdicts or targets.",
    "how_this_build_will_embody_it": "DoorAverages copy."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-06T00:10:00Z",
    "why_it_governs": "Honest: untimed pitches say so; times say where they're measured from; a missing time is '—', never 0.",
    "how_this_build_will_embody_it": "UI copy, averageFieldStats test."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-06T00:10:00Z",
    "why_it_governs": "Measurement: each average states how many pitches it rests on.",
    "how_this_build_will_embody_it": "firstQuestionFrom/pitchStartFrom."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-12-06T00:10:00Z",
    "why_it_governs": "Checklist: founder decision recorded (keep word times).",
    "how_this_build_will_embody_it": "Memory + trigger."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-06T00:10:00Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-06T00:10:00Z",
    "why_it_governs": "Citations require a session read.",
    "how_this_build_will_embody_it": "Every § and A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-06T00:10:00Z",
    "why_it_governs": "The bound is code with a test that fails without it.",
    "how_this_build_will_embody_it": "Mutation check recorded in commands."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-06T00:10:00Z",
    "why_it_governs": "A backfill run only from a local script is not part of the product.",
    "how_this_build_will_embody_it": "Wired into the pitch cron (invariant:audit enforced it)."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-06T00:10:00Z",
    "why_it_governs": "'Verified' means npm run check, named.",
    "how_this_build_will_embody_it": "Ran npm run check before commit."
  },
  {
    "id": "A35",
    "source_file": "ThinkerThinker.md",
    "line_range": "900-919",
    "read_at": "2026-12-06T00:10:00Z",
    "why_it_governs": "Named the reliance: re-reading A39 for this build changed the design (residual → fixed).",
    "how_this_build_will_embody_it": "findings (1)."
  },
  {
    "id": "A39",
    "source_file": "ThinkerThinker.md",
    "line_range": "1026-1041",
    "read_at": "2026-12-06T00:10:00Z",
    "why_it_governs": "Rep/customer comes from the recording's speakers plus the read's one rep pick; no per-line guessing.",
    "how_this_build_will_embody_it": "doorConversation returns null without a named rep (tested)."
  }
]
```
