---
started_at: 2026-12-03T10:20:00Z
trigger: Founder picker 'Engage to-dos & flows (Recommended)' (2026-12-03); gong-teardown.json F26.3 (complete in place, snooze; one to-do list).
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - Phase 20a/20b: flow steps on Today; snooze a step (0425; F26.3)

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: day route + RemoteToday (steps due today); 0425 snooze_until + action 'snooze'; flows.ts applyAction/replayEnrolment; today.ts, enrolments route, publicApiRead read snooze_until; RemoteEngage Snooze control; tests.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: build Phase 20: Engage to-dos and flows.
- why-this-problem-exists: A rep's day was split: Today showed calls and deal to-dos, Engage showed flow steps — two lists to check. And a step that can't be done today could only be skipped or left overdue.
- record-consulted: F26.3 (OBSERVED, help.gong.io AI Tasker): to-dos complete in place, dismiss, reassign (admin), snooze, skip flow steps. 0377 engage_activities is append-only, replayed by flows.ts. Production: 0 engage_activities rows (probe 2026-12-03).
- conflicts-with-framework: NONE.
- ambiguities: Gong's snooze lengths aren't documented; we offer 1, 3, 7 days [ASSUMED]. Admin reassign is left out: an enrolment's rep is the deal's rep (0377 trigger).

## FOUR-LAYER
1. build-structure: snooze is one more replayed action; one database check.
2. operational-effect: a snoozed step leaves today and comes back at its time; Today lists every flow step due.
3. synergetic-comp: Today's step links open Engage, where the step is done; doing it ends the snooze.
4. surface: 'Snooze…' menu; 'Snoozed until …'; step icons on Today.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-03T10:21:00Z",
    "why_it_governs": "Understand first: re-checked the gap scan against the code before building (Phase 20's first pick was already built).",
    "how_this_build_will_embody_it": "Snooze and step stats confirmed absent by grep; the plan says so."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-03T10:21:00Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at, after started_at."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-03T10:21:00Z",
    "why_it_governs": "Outside view: a rep opening Today expects everything due today, not only pipeline items.",
    "how_this_build_will_embody_it": "Flow steps joined to Today's list."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-03T10:21:00Z",
    "why_it_governs": "Holistic: three replays (Today, the step route, the public API) read the same activity rows.",
    "how_this_build_will_embody_it": "All three pass snooze_until to replayEnrolment."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-03T10:21:00Z",
    "why_it_governs": "Four layers: rule (replay), route, database check and screen each tested.",
    "how_this_build_will_embody_it": "flows, route, render and probe tests."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-03T10:21:00Z",
    "why_it_governs": "Proactive: the public API's replay would have shown a snoozed step as due; fixed in the same pass.",
    "how_this_build_will_embody_it": "publicApiRead reads snooze_until."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-03T10:21:00Z",
    "why_it_governs": "External config: a production migration — applied before the code that reads it, verified live, probed.",
    "how_this_build_will_embody_it": "0425 applied; verify:live 35/35; chk0425 rolled back."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-03T10:21:00Z",
    "why_it_governs": "Ground-up: database check first, then the replay, then the screens.",
    "how_this_build_will_embody_it": "Order of the build."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-03T10:21:00Z",
    "why_it_governs": "Single source: the replay decides the due time; the screens show its verdict (dueAt, snoozedUntil).",
    "how_this_build_will_embody_it": "No screen recomputes a due time."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-12-03T10:21:00Z",
    "why_it_governs": "Append-only: a snooze is a new activity row; nothing is edited.",
    "how_this_build_will_embody_it": "0425 adds a column and checks; update/delete rules unchanged and probed."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-03T10:21:00Z",
    "why_it_governs": "Erasure: a snooze holds a time only — no personal data; erasure unchanged.",
    "how_this_build_will_embody_it": "No erasure change."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-03T10:21:00Z",
    "why_it_governs": "The Understanding Gate governs surfaced problems; this build surfaces none.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-03T10:21:00Z",
    "why_it_governs": "Guide, don't overtake: the rep chooses to snooze; nothing is put off for them.",
    "how_this_build_will_embody_it": "Rep action only."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-03T10:21:00Z",
    "why_it_governs": "No claim the system can't back: a failed step read says so, never 'nothing due'.",
    "how_this_build_will_embody_it": "stepsFailed on Today."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-03T10:21:00Z",
    "why_it_governs": "Measurement: a snooze is not counted as a step done in Engage analytics.",
    "how_this_build_will_embody_it": "engageStats ignores snooze."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-12-03T10:21:00Z",
    "why_it_governs": "Checklist: built from the founder's picker choice, written into the plan first.",
    "how_this_build_will_embody_it": "07-BUILD-ORDER Phase 20."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-03T10:21:00Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-03T10:21:00Z",
    "why_it_governs": "Citations require a session read.",
    "how_this_build_will_embody_it": "Every § and A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-03T10:21:00Z",
    "why_it_governs": "A lesson sits in a gate: the database refuses a snooze without a time, a time on another action, or one past 31 days.",
    "how_this_build_will_embody_it": "engage_activities_snooze check."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-03T10:21:00Z",
    "why_it_governs": "Schema-complete is not built: the check was probed on production, not just written.",
    "how_this_build_will_embody_it": "chk0425."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-03T10:21:00Z",
    "why_it_governs": "Verified means the canonical command ran.",
    "how_this_build_will_embody_it": "npm run check, exit code read, before the commit."
  }
]
```
