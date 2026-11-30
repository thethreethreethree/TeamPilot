---
started_at: 2026-11-30T22:25:00Z
trigger: Independent review of the Macro Mode edits (bf4f3228) and RSS Phase 16 (1ef2d352); confirmed findings fixed.
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - Phase 16 and Macro edits review fixes

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: trackerContext callLengthMs on the lines' base (live calls); smart scan skips unplaceable trackers before the AI read; search comments newest-first with a revision cap marked narrower; score filters error on a failed read; Macro live-call trims for the rep only.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: fix the review's four findings.
- why-this-problem-exists: (1) a live call is scanned at Stop, before ended_at, and audio_duration_seconds is set only for uploads, so 'last N' and '% of call' windows never matched live calls; (2) the comments filter kept an arbitrary 1000 (uuid order) and could drop the newest revision; (3) score filters returned a confident empty list on a failed read; (4) the Macro live trims followed the viewer's setting, hiding the transcript from a manager watching.
- record-consulted: the review notes; generateSessionArtifacts at finalize; transcribeUpload's audio_duration_seconds; audioBaseIso; 0333 revisions index.
- conflicts-with-framework: NONE.
- ambiguities: NONE.

## FOUR-LAYER
1. build-structure: one length rule on the lines' base.
2. operational-effect: live calls' windows place their lines; filters fail loud.
3. synergetic-comp: scan, smart scan and preview agree again.
4. surface: a manager watching a live call sees what they did before.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-11-30T22:26:00Z",
    "why_it_governs": "Understand first: the review traced when a live call is scanned (at Stop, before ended_at) and which fields exist then, which is why the windows silently never matched.",
    "how_this_build_will_embody_it": "Length on the lines' base."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-11-30T22:26:00Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at, after started_at."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-11-30T22:26:00Z",
    "why_it_governs": "Outside view: the review read both commits as someone else's code.",
    "how_this_build_will_embody_it": "All four findings fixed."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-11-30T22:26:00Z",
    "why_it_governs": "Holistic: keyword scan, smart scan and preview must agree, or a preview lies about what the tracker will catch.",
    "how_this_build_will_embody_it": "windowAllows, stageAllows, trackerScope shared."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-11-30T22:26:00Z",
    "why_it_governs": "Four layers: immutable scope; filters and windows behave; saved searches and deal links compose; fields with examples.",
    "how_this_build_will_embody_it": "Tests + probe."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-11-30T22:26:00Z",
    "why_it_governs": "Proactive: the smart scan paid for AI reads whose hits would all be thrown away when the call's length was unknown.",
    "how_this_build_will_embody_it": "Unplaceable trackers skipped before the read."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-11-30T22:26:00Z",
    "why_it_governs": "External config: only migration 0420, applied, re-run after the fix, and probed live before the commit.",
    "how_this_build_will_embody_it": "db:apply + probe."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-11-30T22:26:00Z",
    "why_it_governs": "The gap scan named F12.1, F15.18 and F11.3 PARTIAL.",
    "how_this_build_will_embody_it": "Rows move to built."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-11-30T22:26:00Z",
    "why_it_governs": "Single source: one window rule, one stage-at-call reader (single-call uses the batched one), one scope parser for create and preview.",
    "how_this_build_will_embody_it": "Shared modules."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-11-30T22:26:00Z",
    "why_it_governs": "Append-only: tracker scope never changes once saved (the guard), so past hits stay explainable; a new scope is a new tracker.",
    "how_this_build_will_embody_it": "Guard extended; probed."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-11-30T22:26:00Z",
    "why_it_governs": "Erasure: no new text is stored; stage names are the company's own labels.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-11-30T22:26:00Z",
    "why_it_governs": "The Understanding Gate governs surfaced problems; this build surfaces none, so no signal threshold applies.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-11-30T22:26:00Z",
    "why_it_governs": "Guide, don't overtake: managers choose windows and stages; nothing is inferred.",
    "how_this_build_will_embody_it": "Form fields."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-11-30T22:26:00Z",
    "why_it_governs": "No claim the system can't back: a line without a time, or a call of unknown length, is never placed in a window; a failed stage read skips the staged tracker rather than counting every stage.",
    "how_this_build_will_embody_it": "windowAllows; 'failed'."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-11-30T22:26:00Z",
    "why_it_governs": "Measurement: interactivity, monologue and patience come from the newest transcript version, as the call page shows them.",
    "how_this_build_will_embody_it": "Newest version per call."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-11-30T22:26:00Z",
    "why_it_governs": "Checklist: built from the founder's picker choice, written into the plan first.",
    "how_this_build_will_embody_it": "07-BUILD-ORDER and 02-FEATURE-MENU rows."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-11-30T22:26:00Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-11-30T22:26:00Z",
    "why_it_governs": "Citations require a session read.",
    "how_this_build_will_embody_it": "Every §/A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-11-30T22:26:00Z",
    "why_it_governs": "A lesson sits in a gate: the NULL-passes CHECK recurred and was caught by a probe that tries the bad value.",
    "how_this_build_will_embody_it": "Probe tries each refusal."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-11-30T22:26:00Z",
    "why_it_governs": "Schema-complete is not built: every filter and scope is on a screen.",
    "how_this_build_will_embody_it": "Search rail; tracker form; deal and account links."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-11-30T22:26:00Z",
    "why_it_governs": "Verified means the canonical command ran.",
    "how_this_build_will_embody_it": "npm run check, exit code read, before the commit."
  }
]
```
