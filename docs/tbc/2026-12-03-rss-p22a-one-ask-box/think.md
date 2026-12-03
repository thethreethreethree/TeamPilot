---
started_at: 2026-12-03T14:25:00Z
trigger: Phase 22 picker (2026-12-03) failed to open twice ('Stream closed'); the recommended option 'Ask across saved work' was taken, as every picker this session; gap-recheck.md F13.10 STILL OPEN.
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - Phase 22a: one Ask box on Search and Library — deep read past 10 calls (F13.10)

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: search/page.tsx and library/page.tsx use AskCalls; AskCalls labels deep citations from every call; tests. No migration.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: build Phase 22a: Search and Library ask with the shared Ask box.
- why-this-problem-exists: Search and Library each carried a copy of the Ask box capped at 10 calls, while deals and accounts could read 50 deep. A manager asking a saved search about 30 calls got 10 read and no way to read more.
- record-consulted: F13.10 (OBSERVED, gong-teardown.json): calls, folders and streams as context. Re-read: search/page.tsx and library AskFolder asked the newest 10 (2026-11-26); AskCalls (revenue Phase 5, E18) has the deep read. AskCalls labelled citations only from its newest 10, so a deep answer's chip for call 11+ read 'call'.
- conflicts-with-framework: NONE.
- ambiguities: None about behaviour: the shared box is the existing behaviour of deals and accounts.

## FOUR-LAYER
1. build-structure: two copies of the Ask box removed; one component.
2. operational-effect: Search and folders read up to 50 calls deep.
3. synergetic-comp: same route, same access (each call opened as the asker), on-demand agents unchanged.
4. surface: same box as deals and accounts; the folder form keeps its name.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-03T14:26:00Z",
    "why_it_governs": "Understand first: re-read F13.10 against the code; Search and Library already asked over 10 calls.",
    "how_this_build_will_embody_it": "Scope narrowed to the real gap."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-03T14:26:00Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at, after started_at."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-03T14:26:00Z",
    "why_it_governs": "Outside view: a manager with 30 results expects the box to read them, as on a deal.",
    "how_this_build_will_embody_it": "Deep read offered past 10."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-03T14:26:00Z",
    "why_it_governs": "Holistic: one component now serves deals, accounts, Search and Library.",
    "how_this_build_will_embody_it": "Two copies removed."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-03T14:26:00Z",
    "why_it_governs": "Four layers: component, both pages, citation labels tested.",
    "how_this_build_will_embody_it": "Render tests."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-03T14:26:00Z",
    "why_it_governs": "Proactive: found deep citations labelled 'call' past the newest 10.",
    "how_this_build_will_embody_it": "Fixed and tested."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-03T14:26:00Z",
    "why_it_governs": "External config: none; no migration.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-03T14:26:00Z",
    "why_it_governs": "Ground-up: the shared component first, then each page.",
    "how_this_build_will_embody_it": "Order of the build."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-03T14:26:00Z",
    "why_it_governs": "Single source: the Ask route decides access and counts; the pages pass calls only.",
    "how_this_build_will_embody_it": "AskCalls."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-12-03T14:26:00Z",
    "why_it_governs": "Append-only: read-only change; nothing written.",
    "how_this_build_will_embody_it": "No writes."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-03T14:26:00Z",
    "why_it_governs": "Erasure: deep answers are not saved; nothing new stored.",
    "how_this_build_will_embody_it": "No storage."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-03T14:26:00Z",
    "why_it_governs": "The Understanding Gate governs surfaced problems; this build surfaces none.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-03T14:26:00Z",
    "why_it_governs": "Guide, don't overtake: the same grounded, cited coach.",
    "how_this_build_will_embody_it": "Unchanged prompt."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-03T14:26:00Z",
    "why_it_governs": "No claim the system can't back: the box says how many calls it reads; skipped calls are said.",
    "how_this_build_will_embody_it": "Label text."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-03T14:26:00Z",
    "why_it_governs": "Measurement: not a metric surface.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-12-03T14:26:00Z",
    "why_it_governs": "Checklist: Phase 22 written into the plan first.",
    "how_this_build_will_embody_it": "07-BUILD-ORDER Phase 22."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-03T14:26:00Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-03T14:26:00Z",
    "why_it_governs": "Citations require a session read.",
    "how_this_build_will_embody_it": "Every § and A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-03T14:26:00Z",
    "why_it_governs": "A lesson sits in a gate: the label fix has a test that fails without it.",
    "how_this_build_will_embody_it": "AskCalls deep citation test."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-03T14:26:00Z",
    "why_it_governs": "Schema-complete is not built: exercised through both pages' render tests.",
    "how_this_build_will_embody_it": "Search Ask render test."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-03T14:26:00Z",
    "why_it_governs": "Verified means the canonical command ran.",
    "how_this_build_will_embody_it": "npm run check, exit code read, before the commit."
  }
]
```
