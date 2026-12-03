---
started_at: 2026-12-03T12:40:00Z
trigger: Founder picker 'Question trackers (Recommended)' (2026-12-03); gap-recheck.md F11.2 STILL OPEN; gong-teardown.json F11.2 (question-based AI trackers, a side, a warning on a similar tracker).
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - Phase 21: question trackers and the similar-tracker warning (F11.2)

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: 0426 (keyword_trackers.mode, check, guard, view); smartTrackers prompt; smartTrackerScan; trackers route; trackerSimilarity.ts; KeywordTrackers screen; tests; docs/audits/2026-12-03-gap-recheck.md.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: build Phase 21: a tracker written as a plain question, and a warning when a new tracker repeats one already on.
- why-this-problem-exists: Smart trackers need example sentences; a manager thinks in questions ('did they say they're under contract?'). Two trackers for one thing split its count with nothing to warn.
- record-consulted: F11.2 (OBSERVED, gong-teardown.json): question-based trackers with a side and a similar-tracker warning. Smart trackers (0329) already give one AI read per call over all of them; a question rides that read as a smart tracker with mode 'question'.
- conflicts-with-framework: NONE.
- ambiguities: How Gong decides 'similar' is not documented; ours is the same name or most of the content words in common (overlap >= 0.6, at least 2 words) [INFERRED]. The warning never blocks a save [INFERRED from 'warning'].

## FOUR-LAYER
1. build-structure: a mode column on the same table, same kind, same read; the rule in a check and the guard.
2. operational-effect: a question finds the lines that answer yes, on new calls and in backfill.
3. synergetic-comp: cap, hits, carry-forward, themes, agents and adoption unchanged because it stays kind smart.
4. surface: a third radio 'A question'; a 'Question' badge; the warning under the form.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-03T12:41:00Z",
    "why_it_governs": "Understand first: F11.2 re-checked against the code (gap-recheck.md) before building.",
    "how_this_build_will_embody_it": "Smart trackers examples-only and no warning, confirmed by grep."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-03T12:41:00Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at, after started_at."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-03T12:41:00Z",
    "why_it_governs": "Outside view: a manager writes a question, not example sentences.",
    "how_this_build_will_embody_it": "A question is one phrase; the screen asks for it in those words."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-03T12:41:00Z",
    "why_it_governs": "Holistic: a question stays kind smart, so the cap, read, hits, carry-forward, themes and agents are unchanged.",
    "how_this_build_will_embody_it": "No new read path."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-03T12:41:00Z",
    "why_it_governs": "Four layers: check, guard, prompt, route, screen each tested.",
    "how_this_build_will_embody_it": "Route, render, unit tests and the production probe."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-03T12:41:00Z",
    "why_it_governs": "Proactive: found similarity missing question wording and fixed it.",
    "how_this_build_will_embody_it": "Widened STOP and folding."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-03T12:41:00Z",
    "why_it_governs": "External config: migration 0426 applied before the code ships.",
    "how_this_build_will_embody_it": "db:apply verify:live 35/35."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-03T12:41:00Z",
    "why_it_governs": "Ground-up: schema rule first, then prompt, route, screen.",
    "how_this_build_will_embody_it": "Order of the build."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-03T12:41:00Z",
    "why_it_governs": "Single source: the route and the check enforce the same question rule; the screen's length check only explains, the database decides.",
    "how_this_build_will_embody_it": "keyword_trackers_mode."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-12-03T12:41:00Z",
    "why_it_governs": "Append-only: a tracker never changes; the mode joins the guard.",
    "how_this_build_will_embody_it": "Probe: mode change refused."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-03T12:41:00Z",
    "why_it_governs": "Erasure: matched = the company's question, never the customer's words.",
    "how_this_build_will_embody_it": "Unchanged hits writer."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-03T12:41:00Z",
    "why_it_governs": "The Understanding Gate governs surfaced problems; this build surfaces none.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-03T12:41:00Z",
    "why_it_governs": "Guide, don't overtake: the warning names the similar tracker and still lets the manager save.",
    "how_this_build_will_embody_it": "No block."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-03T12:41:00Z",
    "why_it_governs": "No claim the system can't back: a question tracker reports only lines that clearly answer yes.",
    "how_this_build_will_embody_it": "SMART_SYSTEM rule."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-03T12:41:00Z",
    "why_it_governs": "Measurement: two trackers for one thing split a count; the warning protects the count.",
    "how_this_build_will_embody_it": "Similar-tracker warning."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-12-03T12:41:00Z",
    "why_it_governs": "Checklist: picker choice written into the plan first.",
    "how_this_build_will_embody_it": "07-BUILD-ORDER Phase 21."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-03T12:41:00Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-03T12:41:00Z",
    "why_it_governs": "Citations require a session read.",
    "how_this_build_will_embody_it": "Every § and A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-03T12:41:00Z",
    "why_it_governs": "A lesson sits in a gate: the question rule is a database check, not a sentence.",
    "how_this_build_will_embody_it": "keyword_trackers_mode."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-03T12:41:00Z",
    "why_it_governs": "Schema-complete is not built: the probe inserted a real question tracker and read it through the view.",
    "how_this_build_will_embody_it": "Rolled-back probe."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-03T12:41:00Z",
    "why_it_governs": "Verified means the canonical command ran.",
    "how_this_build_will_embody_it": "npm run check, exit code read, before the commit."
  }
]
```
