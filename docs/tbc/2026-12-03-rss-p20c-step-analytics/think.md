---
started_at: 2026-12-03T10:30:00Z
trigger: Founder picker 'Engage to-dos & flows (Recommended)' (2026-12-03); gong-teardown.json F26.9 (step-level metrics count activities not people; drill shows up to 200 people).
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - Phase 20c: how each step of a flow performs, and who is behind each count (F26.9)

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: flows.ts stepStats; GET /api/coach/remote/engage/stats/steps; RemoteEngage FlowSteps; tests. No migration.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: build Phase 20c: step-level flow analytics with a drill to the people.
- why-this-problem-exists: The flow row says how a flow does overall but not where people drop: a manager can't see that step 2 is skipped half the time, or who it was skipped for.
- record-consulted: F26.9 (OBSERVED, help.gong.io engage-analytics): step-level metrics count activities, not people; drill shows up to 200 people. engageStats (flows.ts) already counts a step done as complete/meeting/opt-out-with-outcome; stepStats uses the same rule so the flow row and its steps agree.
- conflicts-with-framework: NONE.
- ambiguities: Gong's exact step columns aren't listed; ours are done, skipped, connected, meetings, replies, opt-outs and connect rate [INFERRED from the flow row's columns].

## FOUR-LAYER
1. build-structure: one pure function beside engageStats, same 'done' rule; one read route.
2. operational-effect: a flow opens to per-step counts and the people behind each.
3. synergetic-comp: each person links their deal in Pipeline; same scope as the flow row.
4. surface: 'Steps' on the flow row; counts are buttons; 'Showing the first 200.'

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-03T10:31:00Z",
    "why_it_governs": "Understand first: re-checked the gap scan against the code before building (Phase 20's first pick was already built).",
    "how_this_build_will_embody_it": "Snooze and step stats confirmed absent by grep; the plan says so."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-03T10:31:00Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at, after started_at."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-03T10:31:00Z",
    "why_it_governs": "Outside view: a rep opening Today expects everything due today, not only pipeline items.",
    "how_this_build_will_embody_it": "Flow steps joined to Today's list."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-03T10:31:00Z",
    "why_it_governs": "Holistic: the flow row (engageStats) and its steps (stepStats) use the same 'done' rule, so they agree.",
    "how_this_build_will_embody_it": "Same rule, tested."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-03T10:31:00Z",
    "why_it_governs": "Four layers: rule (replay), route, database check and screen each tested.",
    "how_this_build_will_embody_it": "flows, route, render and probe tests."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-03T10:31:00Z",
    "why_it_governs": "Proactive: caught 'Connected' counting people while the other columns count actions.",
    "how_this_build_will_embody_it": "Fixed before commit."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-03T10:31:00Z",
    "why_it_governs": "External config: none — no migration, no new setting.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-03T10:31:00Z",
    "why_it_governs": "Ground-up: the pure rule first, then the route, then the screen.",
    "how_this_build_will_embody_it": "Order of the build."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-03T10:31:00Z",
    "why_it_governs": "Single source: the screen shows stepStats' counts; it recomputes nothing.",
    "how_this_build_will_embody_it": "r.connected from the route."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-12-03T10:31:00Z",
    "why_it_governs": "Append-only: read-only feature; nothing written.",
    "how_this_build_will_embody_it": "No writes."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-03T10:31:00Z",
    "why_it_governs": "Erasure: names are read live from contacts_current, never stored, so erasure reaches them.",
    "how_this_build_will_embody_it": "No copy kept."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-03T10:31:00Z",
    "why_it_governs": "The Understanding Gate governs surfaced problems; this build surfaces none.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-03T10:31:00Z",
    "why_it_governs": "Guide, don't overtake: numbers and names only; no judgement written for the manager.",
    "how_this_build_will_embody_it": "Counts only."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-03T10:31:00Z",
    "why_it_governs": "No claim the system can't back: a failed read is a 500 and says so, never zeros.",
    "how_this_build_will_embody_it": "Route and screen."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-03T10:31:00Z",
    "why_it_governs": "Measurement: counts are actions and the screen says so; people listed once.",
    "how_this_build_will_embody_it": "Footnote on the table."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-12-03T10:31:00Z",
    "why_it_governs": "Checklist: built from the founder's picker choice, written into the plan first.",
    "how_this_build_will_embody_it": "07-BUILD-ORDER Phase 20."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-03T10:31:00Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-03T10:31:00Z",
    "why_it_governs": "Citations require a session read.",
    "how_this_build_will_embody_it": "Every § and A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-03T10:31:00Z",
    "why_it_governs": "A lesson sits in a gate: the 200-person cap and 'more' flag are in the pure function, tested.",
    "how_this_build_will_embody_it": "STEP_PEOPLE_CAP."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-03T10:31:00Z",
    "why_it_governs": "Schema-complete is not built: the route is exercised end to end in tests through its reads.",
    "how_this_build_will_embody_it": "Route test."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-03T10:31:00Z",
    "why_it_governs": "Verified means the canonical command ran.",
    "how_this_build_will_embody_it": "npm run check, exit code read, before the commit."
  }
]
```
