---
started_at: 2026-12-05T14:00:00Z
trigger: Founder pickers 2026-12-05 'Time per topic (Recommended)' and 'Add to the existing read (Recommended)'; gap-recheck.md F10.11; gong-teardown.json F10.11 (time per topic).
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - Phase 23: time per topic — minutes from the read every call already gets (F10.11)

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: salesIntelPrompt (numbered lines, topic_spans), salesIntel (topicTime on the intel, intel-v2), topicTime.ts, coverageShare (timed, avgMs, timedCalls), TeamCoverage minutes; tests. No migration.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: build time per topic for the team, from the existing per-call read.
- why-this-problem-exists: Managers saw how many calls covered pricing, not how long calls spent on it — the coaching signal (a 12-minute price fight vs a 2-minute mention) was missing.
- record-consulted: F10.11 (OBSERVED): % of calls per topic, time per topic. coverageShare.ts had the share; OPEN.md:663 lists topic durations as data not captured; topic sections are on request (2026-11-27). salesIntel runs on every call (generateSessionArtifacts) and names the topics coverageShare counts. Live check on a made-up 150-line call (DeepSeek, real prompt): finish stop, ~360 answer tokens of the 1100 budget, 25/25 spans kept, 8.8 s of the 40 s engine limit.
- conflicts-with-framework: NONE.
- ambiguities: Gong's exact time measure is not documented; ours is the sum of the topic's lines' durations, a line lasting until the next (pause capped at 90 s) [INFERRED]. At most 5 ranges per topic keeps the answer inside its budget [OBSERVED in the live check].

## FOUR-LAYER
1. build-structure: one pure module; the read gains an optional field; coverageShare extends its one topic loop.
2. operational-effect: new calls carry topic minutes; the team panel averages them.
3. synergetic-comp: same topic names for share and minutes; on-request sections untouched; old reads still count for share.
4. surface: '~2.5 min a call' on each topic; a note on how many calls the minutes rest on.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-05T14:01:00Z",
    "why_it_governs": "Understand first: found that topic times don't exist and why (11-27 on-request choice), and asked before reversing it.",
    "how_this_build_will_embody_it": "Second picker."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-05T14:01:00Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at, after started_at."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-05T14:01:00Z",
    "why_it_governs": "Outside view: a manager asks how long calls spend on pricing, not only how often.",
    "how_this_build_will_embody_it": "Minutes per topic."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-05T14:01:00Z",
    "why_it_governs": "Holistic: same topic names as the share; the shared answer budget measured live so existing topics aren't lost.",
    "how_this_build_will_embody_it": "Live check."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-05T14:01:00Z",
    "why_it_governs": "Four layers: pure rules, the read, the aggregate, the panel; plus the live model.",
    "how_this_build_will_embody_it": "Tests + live check."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-05T14:01:00Z",
    "why_it_governs": "Proactive: caught the shared 1100-token answer budget risk before shipping.",
    "how_this_build_will_embody_it": "Range cap, measured."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-05T14:01:00Z",
    "why_it_governs": "External config: the AI provider is the outside dependency; exercised live with the product's model.",
    "how_this_build_will_embody_it": "DeepSeek check."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-05T14:01:00Z",
    "why_it_governs": "Ground-up: schema, library, routes, screens.",
    "how_this_build_will_embody_it": "Order of the build."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-05T14:01:00Z",
    "why_it_governs": "Single source: minutes come from the same read that names the topics; coverageShare uses each call's latest read only.",
    "how_this_build_will_embody_it": "coverageShare."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-12-05T14:01:00Z",
    "why_it_governs": "Append-only: times ride the existing append-only event.",
    "how_this_build_will_embody_it": "intel-v2."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-05T14:01:00Z",
    "why_it_governs": "Erasure: the read is an event on the call, deleted by subject (0350); times hold no words.",
    "how_this_build_will_embody_it": "Unchanged."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-05T14:01:00Z",
    "why_it_governs": "The Understanding Gate governs surfaced problems; this build surfaces none.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-05T14:01:00Z",
    "why_it_governs": "Guide, don't overtake: a factual measure, no judgement.",
    "how_this_build_will_embody_it": "Panel text."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-05T14:01:00Z",
    "why_it_governs": "No claim the system can't back: an untimed line gives no minutes; the panel says how many calls minutes rest on; old calls aren't guessed.",
    "how_this_build_will_embody_it": "ms null; note."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-05T14:01:00Z",
    "why_it_governs": "Measurement: minutes are measured from line times, not estimated.",
    "how_this_build_will_embody_it": "topicTime."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-12-05T14:01:00Z",
    "why_it_governs": "Checklist: both pickers recorded; Phase 23 in the plan.",
    "how_this_build_will_embody_it": "07-BUILD-ORDER Phase 23."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-05T14:01:00Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-05T14:01:00Z",
    "why_it_governs": "Citations require a session read.",
    "how_this_build_will_embody_it": "Every § and A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-05T14:01:00Z",
    "why_it_governs": "A lesson sits in a gate: the span cap is in the prompt and the parser bound, both tested.",
    "how_this_build_will_embody_it": "MAX_SPANS."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-05T14:01:00Z",
    "why_it_governs": "Schema-complete is not built: the real prompt ran against the live model and parsed.",
    "how_this_build_will_embody_it": "Live check."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-05T14:01:00Z",
    "why_it_governs": "Verified means the canonical command ran.",
    "how_this_build_will_embody_it": "npm run check, exit code read, before the commit."
  }
]
```
