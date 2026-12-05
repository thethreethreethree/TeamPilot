---
started_at: 2026-12-05T14:05:00Z
trigger: Founder picker 2026-12-05 'Mandatory-watch lessons (Recommended)'; gap-recheck.md F17.2; gong-teardown.json F17.2 (Mandatory watch: no skip, no speed-up).
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - Phase 24: must-listen lessons — no skipping, no speed-up, server-timed (F17.2); erasure no longer blocked by a lesson's library link

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: 0428 (must_watch, training_lesson_listens, steps' update rule yields to erasure, rss_erase_sessions = 0427 + unlink step); lessonListen.ts, lessonListenServer.ts; listen route; course-assignments PUT gate; courses route length check; CourseManager checkbox; AssignedCourses MustListen player; verify:live erasure-reference check; tests.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: build mandatory-watch lessons (F17.2).
- why-this-problem-exists: A lesson could point at a library call, but the rep opened it elsewhere and ticked it by hand — a manager couldn't require that a call actually be heard.
- record-consulted: F17.2 (OBSERVED): 'a Gong call or snippet (optional Mandatory watch: no skip, no speed-up)'. 0359 lets a lesson carry library_item_id; PUT course-assignments inserted a completion after only the owner/current-step/kind checks. Live probe: training_course_steps_library_item_id_fkey has confdeltype 'a' and rss_erase_sessions deletes library_items -> erasing such a call fails 23503 (reproduced in a rolled-back transaction); 0 such lessons on production.
- conflicts-with-framework: NONE.
- ambiguities: Gong's player is video; ours is call audio, so 'watch' is 'listen' [OBSERVED: calls are audio]. The server can prove time passed since the start, not attention [INFERRED]; the screen and docs say 'listen in full', never 'we checked'. A completion made before a lesson became must-listen still counts [ASSUMED acceptable; flagged R2].

## FOUR-LAYER
1. build-structure: pure rules in lessonListen.ts; the library check in one server file using the library's own canPlay; one append-only table.
2. operational-effect: a must-listen lesson can't be marked done until a start has been open its length (server verdict listenedThrough); player blocks skip and speed.
3. synergetic-comp: course grants nothing the library wouldn't (removed, hidden, folder, consent); erasure now unlinks lessons instead of failing; ordinary lessons unchanged.
4. surface: 'Start listening', play/pause, heard-so-far bar, countdown, Mark done opens at the end; editor checkbox says what it does.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-05T14:31:00Z",
    "why_it_governs": "Understand first: read 0355/0359, the route and the library's canPlay before designing; found the erasure FK by reading erasure's body.",
    "how_this_build_will_embody_it": "Probe p24a/p24b."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-05T14:31:00Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at, after started_at."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-05T14:31:00Z",
    "why_it_governs": "Outside view: a manager wants proof a call was heard, not a tick box.",
    "how_this_build_will_embody_it": "Server-timed completion."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-05T14:31:00Z",
    "why_it_governs": "Holistic: traced erasure, the library rules, the editor, the rep's list.",
    "how_this_build_will_embody_it": "Erasure fix + openListenItem."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-05T14:31:00Z",
    "why_it_governs": "Four layers: structure, server gate, composition with library/erasure, the player.",
    "how_this_build_will_embody_it": "Tests + live probes."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-05T14:31:00Z",
    "why_it_governs": "Proactive: found and fixed the blocked-erasure defect while building; swept the class.",
    "how_this_build_will_embody_it": "p24c sweep."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-05T14:31:00Z",
    "why_it_governs": "External config: storage signing is the only outside dependency, already used by the library; sign time extended for long lessons.",
    "how_this_build_will_embody_it": "expiresInSeconds."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-05T14:31:00Z",
    "why_it_governs": "Ground-up: schema, library, routes, screens.",
    "how_this_build_will_embody_it": "Order of the build."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-05T14:31:00Z",
    "why_it_governs": "Single source: the completion branches on listenedThrough; playability is the library's canPlay verdict, given the library route's inputs.",
    "how_this_build_will_embody_it": "PUT gate; openListenItem."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-12-05T14:31:00Z",
    "why_it_governs": "Append-only: listens are rows with no update/delete; steps stay versioned.",
    "how_this_build_will_embody_it": "0428 rules."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-05T14:31:00Z",
    "why_it_governs": "Erasure: was blockable; now clears the lesson's pointer to the erased item (the only path allowed to update steps); listens hold no words.",
    "how_this_build_will_embody_it": "0428 + verify:live check."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-05T14:31:00Z",
    "why_it_governs": "The Understanding Gate governs surfaced problems; this build surfaces none.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-05T14:31:00Z",
    "why_it_governs": "Guide, don't overtake: the manager chooses must-listen per lesson; the rep is told plainly what is required.",
    "how_this_build_will_embody_it": "Checkbox, player text."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-05T14:31:00Z",
    "why_it_governs": "No claim the system can't back: says 'listen in full', not 'we checked you listened'; unknown lengths refused, never guessed.",
    "how_this_build_will_embody_it": "listenNeedMs null."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-05T14:31:00Z",
    "why_it_governs": "Measurement: completion is a measured time on the server's clock.",
    "how_this_build_will_embody_it": "listenedThrough."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-12-05T14:31:00Z",
    "why_it_governs": "Checklist: picker recorded; Phase 24 in the plan.",
    "how_this_build_will_embody_it": "07-BUILD-ORDER Phase 24."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-05T14:31:00Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-05T14:31:00Z",
    "why_it_governs": "Citations require a session read.",
    "how_this_build_will_embody_it": "Every § and A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-05T14:31:00Z",
    "why_it_governs": "A lesson sits in a gate: the erasure-reference class is a verify:live check, proven to fail on the old body.",
    "how_this_build_will_embody_it": "verify-invariants-live.mjs."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-05T14:31:00Z",
    "why_it_governs": "Schema-complete is not built: the flag has a write path (editor), a read path (rep's list) and a working player.",
    "how_this_build_will_embody_it": "Render + route tests."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-05T14:31:00Z",
    "why_it_governs": "Verified means the canonical command ran.",
    "how_this_build_will_embody_it": "npm run check, exit code read, before the commit."
  }
]
```
