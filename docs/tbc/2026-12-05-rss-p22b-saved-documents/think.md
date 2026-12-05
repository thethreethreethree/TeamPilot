---
started_at: 2026-12-05T09:20:00Z
trigger: Founder picker 2026-12-05 'Resume 22b (Recommended)'; gap-recheck.md F13.11 STILL OPEN; gong-teardown.json F13.11 (create documents, revise in place).
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - Phase 22b: saved documents — keep an Ask answer, revise it from the same calls (F13.11)

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: 0427 (coach_documents, coach_document_versions, erasure step); coachDocuments.ts; documents routes; Documents page + tab; AskCalls 'Save as document'; audit allowlists; tests.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: build Phase 22b: an Ask answer saved as a document its owner can revise; earlier versions kept.
- why-this-problem-exists: An Ask answer vanished when the page closed; a manager who wanted a battlecard, FAQ or call brief from calls had to copy it out, and couldn't refine it against the calls.
- record-consulted: F13.11 (OBSERVED, gong-teardown.json): produce docs from calls; revise in place; assistant_outputs(chat_id, kind, content). Ours: owner-only like ask_coach_chats (0281); versions append-only; erasure deletes documents drawn from an erased call, as account_briefs (0409).
- conflicts-with-framework: NONE.
- ambiguities: Gong's separate document/asset permissions are not built: a document is its owner's [INFERRED, smallest safe default]. Version cap 20 [INFERRED, bounds AI cost].

## FOUR-LAYER
1. build-structure: two append-only tables; one library holds every rule and write; routes are thin.
2. operational-effect: save from any Ask box; revise from the Documents page; old versions readable.
3. synergetic-comp: same Ask read (askCoach / deep) and access; hidden calls withheld (0337); erasure step.
4. surface: 'Save as document' under the answer; Documents tab; versions as v1..vn; Revise box.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-05T09:21:00Z",
    "why_it_governs": "Understand first: F13.11 re-read against the code; Ask answers were not kept anywhere.",
    "how_this_build_will_embody_it": "Gap confirmed by grep (battlecard.ts stores nothing)."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-05T09:21:00Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at, after started_at."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-05T09:21:00Z",
    "why_it_governs": "Outside view: a manager wants to keep and refine what the coach wrote, not copy-paste it.",
    "how_this_build_will_embody_it": "Save + Revise."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-05T09:21:00Z",
    "why_it_governs": "Holistic: same Ask read and access; hidden calls (0337) and erasure (§3.1.1) both extended.",
    "how_this_build_will_embody_it": "Library + 0427."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-05T09:21:00Z",
    "why_it_governs": "Four layers: library rules, routes, both screens, live schema probe.",
    "how_this_build_will_embody_it": "Tests + rolled-back probe."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-05T09:21:00Z",
    "why_it_governs": "Proactive: kept the coach's words, not the box's skipped-calls note; old citation numbers written out before a revision.",
    "how_this_build_will_embody_it": "Findings."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-05T09:21:00Z",
    "why_it_governs": "External config: migration 0427 applied before the code ships.",
    "how_this_build_will_embody_it": "db:apply verify:live 35/35."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-05T09:21:00Z",
    "why_it_governs": "Ground-up: schema, library, routes, screens.",
    "how_this_build_will_embody_it": "Order of the build."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-05T09:21:00Z",
    "why_it_governs": "Single source: the library decides access, caps and versions; routes and screens pass its verdicts through.",
    "how_this_build_will_embody_it": "Route tests."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-12-05T09:21:00Z",
    "why_it_governs": "Append-only: a revision is a new version row; documents never change.",
    "how_this_build_will_embody_it": "Probe: update/delete refused."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-05T09:21:00Z",
    "why_it_governs": "Erasure: documents and versions deleted when any of their calls is erased; the one path allowed.",
    "how_this_build_will_embody_it": "rss_erase_sessions step; probe."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-05T09:21:00Z",
    "why_it_governs": "The Understanding Gate governs surfaced problems; this build surfaces none.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-05T09:21:00Z",
    "why_it_governs": "Guide, don't overtake: the owner says what to change; the coach only rewrites from the calls.",
    "how_this_build_will_embody_it": "Revise box."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-05T09:21:00Z",
    "why_it_governs": "No claim the system can't back: 'AI off' changes nothing and says so; no fact the calls don't show.",
    "how_this_build_will_embody_it": "Suppressed path; revision rules."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-05T09:21:00Z",
    "why_it_governs": "Measurement: not a metric surface.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-12-05T09:21:00Z",
    "why_it_governs": "Checklist: picker answer; Phase 22 in the plan.",
    "how_this_build_will_embody_it": "07-BUILD-ORDER Phase 22."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-05T09:21:00Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-05T09:21:00Z",
    "why_it_governs": "Citations require a session read.",
    "how_this_build_will_embody_it": "Every § and A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-05T09:21:00Z",
    "why_it_governs": "A lesson sits in a gate: version rules are database checks, tested live.",
    "how_this_build_will_embody_it": "coach_document_versions_instruction."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-05T09:21:00Z",
    "why_it_governs": "Schema-complete is not built: the probe wrote a document and two versions through the live schema.",
    "how_this_build_will_embody_it": "Rolled-back probe."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-05T09:21:00Z",
    "why_it_governs": "Verified means the canonical command ran.",
    "how_this_build_will_embody_it": "npm run check, exit code read, before the commit."
  }
]
```
