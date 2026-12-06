---
started_at: 2026-12-06T03:57:11Z
trigger: Composition audit after E28/E29 (this session): the pipeline Ask box gave the AI each deal's last call but not its logged replies or meetings, and chose its 60-deal window by last call only.
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - Pipeline Ask sees logged replies and meetings

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: askPipeline.ts: each deal's facts add 'last customer reply or meeting (logged by another tool)' when there is one; the 60-deal window is ordered by lastContactAt (call or logged reply, E29's rule); askPipeline.test +2; Engage build order E35.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: Keep every surface that reasons about deal contact consistent with E28/E29.
- why-this-problem-exists: Asked 'which customers went silent?', the AI saw 'last call: none' for a deal whose customer emailed yesterday — and a deal with an old call but a fresh reply could fall outside the 60 deals the AI reads.
- record-consulted: askPipeline builds a numbered context per deal and caps it at PIPELINE_CAP (60) by recent activity; risk words come from dealRisk, which already uses lastContactAt (E29). Deals without a logged reply had to read exactly as before (existing test pins).
- conflicts-with-framework: NONE.
- ambiguities: Shown only when present, so deals without logged activity are unchanged. The deal brief stays calls-only by its spec (every point cites a transcript line); noted, not changed.

## FOUR-LAYER
1. build-structure: one segment and one ordering function, reusing lastContactAt.
2. operational-effect: the AI is told the reply date; a recently replied deal enters the window.
3. composition: the answer now agrees with the board's quiet warning and the flow-step notice (E34).
4. UI: none; the answer changes.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-06T04:00:43Z",
    "why_it_governs": "Understand first: read how the pipeline context is built and capped before changing what it carries.",
    "how_this_build_will_embody_it": "askPipeline.ts."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-06T04:00:43Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at, after started_at."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-06T04:00:43Z",
    "why_it_governs": "Outside view: an assistant that calls a customer silent the day after they emailed loses the rep's trust in every other answer.",
    "how_this_build_will_embody_it": "why."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-06T04:00:43Z",
    "why_it_governs": "Holistic: deals without logged replies read exactly as before; only the ordering input changed.",
    "how_this_build_will_embody_it": "tests."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-06T04:00:43Z",
    "why_it_governs": "Traced: CRM logs a reply; manager asks the pipeline box who went silent; the deal is in the window with its reply date.",
    "how_this_build_will_embody_it": "ordering test."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-06T04:00:43Z",
    "why_it_governs": "Found by sweeping every consumer of 'last call' after E29 introduced last contact.",
    "how_this_build_will_embody_it": "trigger."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-06T04:00:43Z",
    "why_it_governs": "No external config beyond the CRM keys E28 already uses.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-06T04:00:43Z",
    "why_it_governs": "Ground-up: schema, library, routes, screens.",
    "how_this_build_will_embody_it": "Order of the build."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-06T04:00:43Z",
    "why_it_governs": "Ordering consumes lastContactAt, the same function the quiet rule uses, not a new comparison.",
    "how_this_build_will_embody_it": "dealRisk.ts."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-12-06T04:00:43Z",
    "why_it_governs": "Read-only: the AI context is built from stored facts; nothing new is written.",
    "how_this_build_will_embody_it": "askPipeline.ts."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-06T04:00:43Z",
    "why_it_governs": "Only a date is added to the AI context; no customer words, so erasure is unchanged.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-06T04:00:43Z",
    "why_it_governs": "No problem surfaced by the System.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-06T04:00:43Z",
    "why_it_governs": "Unchanged: the person asks and reads; nothing is acted on.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-06T04:00:43Z",
    "why_it_governs": "The reply line appears only when the record has one; absence is not stated as 'no reply'.",
    "how_this_build_will_embody_it": "context test."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-06T04:00:43Z",
    "why_it_governs": "No metric changes: this alters what the AI reads, not anything counted.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-12-06T04:00:43Z",
    "why_it_governs": "Checklist run; no founder decision needed.",
    "how_this_build_will_embody_it": "Same scope pattern."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-06T04:00:43Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-06T04:00:43Z",
    "why_it_governs": "Citations require a session read.",
    "how_this_build_will_embody_it": "Every § and A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-06T04:00:43Z",
    "why_it_governs": "Each rule fails a test when removed (mutations).",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-06T04:00:43Z",
    "why_it_governs": "Reachable: the button sits on every due email step on Today.",
    "how_this_build_will_embody_it": "StepCard."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-06T04:00:43Z",
    "why_it_governs": "'Verified' means npm run check, named.",
    "how_this_build_will_embody_it": "Ran npm run check before commit."
  },
  {
    "id": "A35",
    "source_file": "ThinkerThinker.md",
    "line_range": "900-919",
    "read_at": "2026-12-06T04:00:43Z",
    "why_it_governs": "Named the reliance: lastContactAt treats a meeting held as contact, as 0439 does.",
    "how_this_build_will_embody_it": "dealRisk.ts."
  },
  {
    "id": "A39",
    "source_file": "ThinkerThinker.md",
    "line_range": "1026-1041",
    "read_at": "2026-12-06T04:00:43Z",
    "why_it_governs": "AI surface: the line says the reply was logged by another tool and is the customer's, so the model doesn't credit it to the rep.",
    "how_this_build_will_embody_it": "askPipeline.ts."
  }
]
```
