---
started_at: 2026-11-30T04:10:00Z
trigger: Founder picker "Search depth (Recommended)" (RSS plan Phase 16; Gong F12.1, F15.18, F11.3).
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - Search depth: more filters, scorecard filter, tracker window and stages

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: search.ts (length, deal/account, comments, monologue/interactivity/patience, rubric); search page fields; 'Search this deal's/account's calls' links; 0420 tracker window/stages; trackers.ts windowAllows/stageAllows; trackerContext.ts; trackerScope.ts; both scanners (paged transcript reads); create and preview routes; KeywordTrackers form.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: deepen call search (F12.1), filter by scorecard (F15.18), and let a tracker count only part of a call or only at deal stages (F11.3).
- why-this-problem-exists: search lacked length, deal/account, comment and conversation-stat filters and a scorecard filter; trackers could only count the first N minutes, never the end of a call or a share, and not by deal stage.
- record-consulted: gap scan rows F12.1/F15.18/F11.3; gong-teardown F11.3/F12.1/F15.18; search.ts; 0276/0335/0352/0361 tracker migrations; trackerScan/smartTrackerScan; remote_prospect_calls; 0303 stage events; 0277 interaction stats; conversationDuration.
- conflicts-with-framework: NONE.
- ambiguities: Participant filters and AND/OR logic stay out (no meeting invites imported; filters stay 'all of these') — stated in the plan.

## FOUR-LAYER
1. build-structure: no new table; tracker scope as immutable columns; one window rule and one stage-at-call reader.
2. operational-effect: each filter narrows; a windowed or staged tracker counts only there.
3. synergetic-comp: saved and followed searches carry the new params; the deal and account pages link into search; the preview counts what the saved tracker will.
4. surface: fields in the search rail and the tracker form, with examples.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-11-30T04:11:00Z",
    "why_it_governs": "Understand first: the gaps were read from the gap scan and the teardown; the stage a tracker should use is the deal's stage when the call happened, read from the append-only stage events, not today's stage.",
    "how_this_build_will_embody_it": "stageAtCall from 0303's log."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-11-30T04:11:00Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at, after started_at."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-11-30T04:11:00Z",
    "why_it_governs": "Outside view: a 'last 25%' tracker on a truncated transcript would quietly miss every hit — the unpaged read was found by asking what the window needs.",
    "how_this_build_will_embody_it": "Paged reads."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-11-30T04:11:00Z",
    "why_it_governs": "Holistic: keyword scan, smart scan and preview must agree, or a preview lies about what the tracker will catch.",
    "how_this_build_will_embody_it": "windowAllows, stageAllows, trackerScope shared."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-11-30T04:11:00Z",
    "why_it_governs": "Four layers: immutable scope; filters and windows behave; saved searches and deal links compose; fields with examples.",
    "how_this_build_will_embody_it": "Tests + probe."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-11-30T04:11:00Z",
    "why_it_governs": "Proactive: the scanners' unpaged reads and the capped batch read were found while building.",
    "how_this_build_will_embody_it": "Fixed."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-11-30T04:11:00Z",
    "why_it_governs": "External config: only migration 0420, applied, re-run after the fix, and probed live before the commit.",
    "how_this_build_will_embody_it": "db:apply + probe."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-11-30T04:11:00Z",
    "why_it_governs": "The gap scan named F12.1, F15.18 and F11.3 PARTIAL.",
    "how_this_build_will_embody_it": "Rows move to built."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-11-30T04:11:00Z",
    "why_it_governs": "Single source: one window rule, one stage-at-call reader (single-call uses the batched one), one scope parser for create and preview.",
    "how_this_build_will_embody_it": "Shared modules."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-11-30T04:11:00Z",
    "why_it_governs": "Append-only: tracker scope never changes once saved (the guard), so past hits stay explainable; a new scope is a new tracker.",
    "how_this_build_will_embody_it": "Guard extended; probed."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-11-30T04:11:00Z",
    "why_it_governs": "Erasure: no new text is stored; stage names are the company's own labels.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-11-30T04:11:00Z",
    "why_it_governs": "The Understanding Gate governs surfaced problems; this build surfaces none, so no signal threshold applies.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-11-30T04:11:00Z",
    "why_it_governs": "Guide, don't overtake: managers choose windows and stages; nothing is inferred.",
    "how_this_build_will_embody_it": "Form fields."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-11-30T04:11:00Z",
    "why_it_governs": "No claim the system can't back: a line without a time, or a call of unknown length, is never placed in a window; a failed stage read skips the staged tracker rather than counting every stage.",
    "how_this_build_will_embody_it": "windowAllows; 'failed'."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-11-30T04:11:00Z",
    "why_it_governs": "Measurement: interactivity, monologue and patience come from the newest transcript version, as the call page shows them.",
    "how_this_build_will_embody_it": "Newest version per call."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-11-30T04:11:00Z",
    "why_it_governs": "Checklist: built from the founder's picker choice, written into the plan first.",
    "how_this_build_will_embody_it": "07-BUILD-ORDER and 02-FEATURE-MENU rows."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-11-30T04:11:00Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-11-30T04:11:00Z",
    "why_it_governs": "Citations require a session read.",
    "how_this_build_will_embody_it": "Every §/A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-11-30T04:11:00Z",
    "why_it_governs": "A lesson sits in a gate: the NULL-passes CHECK recurred and was caught by a probe that tries the bad value.",
    "how_this_build_will_embody_it": "Probe tries each refusal."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-11-30T04:11:00Z",
    "why_it_governs": "Schema-complete is not built: every filter and scope is on a screen.",
    "how_this_build_will_embody_it": "Search rail; tracker form; deal and account links."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-11-30T04:11:00Z",
    "why_it_governs": "Verified means the canonical command ran.",
    "how_this_build_will_embody_it": "npm run check, exit code read, before the commit."
  }
]
```
