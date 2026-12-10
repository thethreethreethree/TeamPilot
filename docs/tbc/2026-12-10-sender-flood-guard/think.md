---
started_at: 2026-12-10T02:16:13Z
trigger: Founder 2026-12-10 urgent full review; the id-list sweep flagged the care email flood guard.
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - The email flood guard counts a sender with hundreds of threads instead of reading 0

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: New src/lib/care/senderAiReplies.ts countSenderAiReplies: the sender's conversations paged by id, AI replies counted IN_CHUNK conversations a request, stopping at the cap; null on a failed read. The care inbound email route uses it; on null it behaves as before (the AI replies) and the choice is filed for the founder. The moved conversations read is now pinned to company_id as well as customer_id, and its stale invariant-audit exception (route.ts::support_conversations::customer_id) is removed.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: Founder 2026-12-10 (urgent review; no poorly built product in front of clients).
- why-this-problem-exists: The guard exists to stop one sender opening many threads to farm AI replies. It read the sender's conversations unpaged and put every id in one count request: past ~390 threads the request failed, the error was ignored, the count read 0, and the AI kept replying — open exactly in the case it guards.
- record-consulted: [OBSERVED] route.ts read support_conversations by customer_id with no paging, then .in(conversation_id, all ids) count head; the count error was not checked. [OBSERVED] URL limit measured today: 396 bare uuids pass, 400 fail.
- conflicts-with-framework: NONE.
- ambiguities: [ASSUMED] no sender has 390+ threads in production today (not probed: it would read customer rows). The failed-count behaviour (reply vs suppress) is a founder decision, filed in OPEN.md with a recommendation.

## FOUR-LAYER
1. build-structure: the count in its own module, testable without the route.
2. operational-effect: the guard trips for a many-thread flood.
3. composition: the intake is unchanged; only the AI auto-reply is gated, as before.
4. UI: none.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-10T02:16:15Z",
    "why_it_governs": "Each read was traced and its maximum list size found before the change.",
    "how_this_build_will_embody_it": "record."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-10T02:16:15Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at and compared byte-for-byte with HEAD."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-10T02:16:15Z",
    "why_it_governs": "Outside view: what a client sees in a demo — a lost pitch, a wrong count, a page that never changes.",
    "how_this_build_will_embody_it": "why."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-10T02:16:15Z",
    "why_it_governs": "Holistic: the read layer's fixes serve every board that reads them (Breakdown, rubric screens).",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-10T02:16:15Z",
    "why_it_governs": "Rep flow: the rep opens their calls list; every call shows its badge and signals however many there are.",
    "how_this_build_will_embody_it": "layers."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-10T02:16:15Z",
    "why_it_governs": "Eighteenth item of the urgent review: a security-relevant finding from the id-list sweep.",
    "how_this_build_will_embody_it": "record."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-10T02:16:15Z",
    "why_it_governs": "No external config: both paths use the existing route and profile flag.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-10T02:16:15Z",
    "why_it_governs": "Ground-up: the shared paging helper first, then each read that uses a list of ids.",
    "how_this_build_will_embody_it": "record."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-10T02:16:15Z",
    "why_it_governs": "One split owned by the loader instead of copied into each caller; the helper is the single source.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-12-10T02:16:15Z",
    "why_it_governs": "The suppression event is the existing append-only write.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-10T02:16:15Z",
    "why_it_governs": "Erasure unaffected: no data path changed.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-10T02:16:15Z",
    "why_it_governs": "Understanding gate unaffected, verdict: no problem surfacing changes.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-10T02:16:15Z",
    "why_it_governs": "The behaviour change a customer would feel (suppress on failure) is left to the founder, not taken.",
    "how_this_build_will_embody_it": "ambiguities."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-10T02:16:15Z",
    "why_it_governs": "Unaffected: read paths only; no AI.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-10T02:16:15Z",
    "why_it_governs": "Unaffected: display only.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-12-10T02:16:15Z",
    "why_it_governs": "Checklist run; no founder decision was needed (no choice among courses).",
    "how_this_build_will_embody_it": "request."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-10T02:16:15Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-10T02:16:15Z",
    "why_it_governs": "Citations require a session read; every cited § and A is in this manifest.",
    "how_this_build_will_embody_it": "Every § and A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-10T02:16:15Z",
    "why_it_governs": "Each new test fails on the old code.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-10T02:16:15Z",
    "why_it_governs": "Reachable: both tests run in the web npm run check and CI.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-10T02:16:15Z",
    "why_it_governs": "'Verified' means the named commands with exit codes.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A35",
    "source_file": "ThinkerThinker.md",
    "line_range": "900-919",
    "read_at": "2026-12-10T02:16:15Z",
    "why_it_governs": "Named the reliance: no many-thread sender assumed in production, not probed.",
    "how_this_build_will_embody_it": "ambiguities."
  },
  {
    "id": "A39",
    "source_file": "ThinkerThinker.md",
    "line_range": "1026-1041",
    "read_at": "2026-12-10T02:16:15Z",
    "why_it_governs": "AI surface unaffected: read and display only.",
    "how_this_build_will_embody_it": "scope."
  }
]
```
