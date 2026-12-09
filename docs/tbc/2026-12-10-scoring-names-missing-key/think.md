---
started_at: 2026-12-09T21:19:18Z
trigger: Founder 2026-12-10 urgent full review; the gap named in 2026-12-10-missing-ai-key-defers (scoreSession reported a missing key as 'errored').
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - Score them all says the AI key is missing, and stops, instead of failing every recording

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: Server/web: scoreSession refusal provider_key (isProviderKeyUnusable), recorded as the AI_UNAVAILABLE session failure; the backfill halts on it like provider_down; the pitch-score route answers 503; UnscoredBacklog names it.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: Founder 2026-12-10 (urgent review; no poorly built product in front of clients).
- why-this-problem-exists: With the AI key missing or refused, 'Score them all' walked every recording and reported each as 'failed unexpectedly (a fault on our side)', which points a manager at the wrong cause.
- record-consulted: [OBSERVED] scoreSession catch: quota -> provider_out_of_credit, isProviderOutage -> provider_down, else errored. [OBSERVED] backfill route halts on suppressed, provider_out_of_credit, provider_down, store_failed x2. [OBSERVED] session failure codes are a closed list (0275); AI_UNAVAILABLE exists, so no migration.
- conflicts-with-framework: NONE.
- ambiguities: provider_key is recorded under the existing AI_UNAVAILABLE failure code rather than a new one (a new code would need a migration; unrequested scope never reaches a migration).

## FOUR-LAYER
1. build-structure: one more refusal on the existing union; the compiler forces every Record map to name it.
2. operational-effect: a manager sees the true cause and the run stops at the first recording.
3. composition: the same verdict the pitch worker and the dissect use.
4. UI: one new sentence in the backlog panel.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-09T21:19:20Z",
    "why_it_governs": "Each finding was traced in the code before a change.",
    "how_this_build_will_embody_it": "record."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-09T21:19:20Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at and compared byte-for-byte with HEAD."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-09T21:19:20Z",
    "why_it_governs": "Outside view: what a client sees in a demo — a lost pitch, a wrong count, a page that never changes.",
    "how_this_build_will_embody_it": "why."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-09T21:19:20Z",
    "why_it_governs": "Holistic: the read layer's fixes serve every board that reads them (Breakdown, rubric screens).",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-09T21:19:20Z",
    "why_it_governs": "Manager flow: press Score them all with the key missing; one stop, the true cause named.",
    "how_this_build_will_embody_it": "layers."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-09T21:19:20Z",
    "why_it_governs": "Eighth item of the urgent review: the adjacent gap the previous build named, closed.",
    "how_this_build_will_embody_it": "ambiguities."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-09T21:19:20Z",
    "why_it_governs": "The AI key is external config; its absence now names itself to the manager.",
    "how_this_build_will_embody_it": "why."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-09T21:19:20Z",
    "why_it_governs": "Ground-up: the paging helper first, then each route, then the screen.",
    "how_this_build_will_embody_it": "record."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-09T21:19:20Z",
    "why_it_governs": "One verdict (isProviderKeyUnusable) consumed by scoring, the worker and the dissect.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-12-09T21:19:20Z",
    "why_it_governs": "No event or row semantics changed; deferral keeps the pitch's status and attempt count.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-09T21:19:20Z",
    "why_it_governs": "Erasure unaffected: no data path changed.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-09T21:19:20Z",
    "why_it_governs": "Understanding gate unaffected, verdict: no problem surfacing changes.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-09T21:19:20Z",
    "why_it_governs": "Guide-don't-overtake unaffected: no AI.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-09T21:19:20Z",
    "why_it_governs": "No AI output changed; nothing is scored while the key is missing.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-09T21:19:20Z",
    "why_it_governs": "Unaffected: no figure changed.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-12-09T21:19:20Z",
    "why_it_governs": "Checklist run; no founder decision was needed (no choice among courses).",
    "how_this_build_will_embody_it": "request."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-09T21:19:20Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-09T21:19:20Z",
    "why_it_governs": "Citations require a session read; every cited § and A is in this manifest.",
    "how_this_build_will_embody_it": "Every § and A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-09T21:19:20Z",
    "why_it_governs": "Each new test fails if the refusal branch or the halt is reverted.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-09T21:19:20Z",
    "why_it_governs": "Reachable: the new test runs in npm run check and CI.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-09T21:19:20Z",
    "why_it_governs": "'Verified' means the named commands with exit codes.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A35",
    "source_file": "ThinkerThinker.md",
    "line_range": "900-919",
    "read_at": "2026-12-09T21:19:20Z",
    "why_it_governs": "Named the reliance: the existing AI_UNAVAILABLE code stands for a key problem too.",
    "how_this_build_will_embody_it": "ambiguities."
  },
  {
    "id": "A39",
    "source_file": "ThinkerThinker.md",
    "line_range": "1026-1041",
    "read_at": "2026-12-09T21:19:20Z",
    "why_it_governs": "AI surface: only the failure classification changed; no prompt or output.",
    "how_this_build_will_embody_it": "scope."
  }
]
```
