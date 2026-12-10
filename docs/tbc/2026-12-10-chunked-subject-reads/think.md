---
started_at: 2026-12-10T01:21:09Z
trigger: Founder 2026-12-10 urgent full review; sweep of every read that sends a list of ids in one request.
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - Long id lists are split, and the coaching inbox fails loud instead of showing 0 s listened

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: Sessions-list route: its three events reads (badge, dissect attempted, signals) go 100 subjects a request through fetchAllPagedIn. loadCoachingEvents splits any list longer than 150 calls itself, so my-coaching (up to 500 requests) cannot build a request too long to send. Coaching inbox: its call, rep and listen reads (up to 300 calls) go 100 ids a request, paged by id to the end; a failed read is a 500 instead of blank call labels or 0 seconds listened.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: Founder 2026-12-10 (urgent review; no poorly built product in front of clients).
- why-this-problem-exists: The sessions list sent up to 500 'sales_session:<uuid>' subjects in one request, about 25 KB of URL; past the server's URL limit the read is refused and the list loses its badges and signals for a busy rep. loadCoachingEvents had the same shape for any caller that did not chunk.
- record-consulted: [OBSERVED] list/route.ts read up to 500 sessions and passed every subject to one .in(). [OBSERVED] my-coaching passes the session ids of up to 500 feedback requests to loadCoachingEvents unsplit; coaching-metrics and publicApiRead already split at 150. [OBSERVED] coverage, marketRead, marketErasure and dealSentiment already chunk; dissectBackfill, salesWhyPatterns (60), readDisputes (<=500 bounded by limit) and statsBackfill (200 pitches) are bounded. [OBSERVED] assetReadout's two reads are unbounded and already carry a documented KNOWN LIMITATION (internal founder-files, low volume). [OBSERVED] coaching-inbox read listen_events for up to 300 calls in one unpaged request, logged a failure and showed 0 s; the coaching_sessions and profiles reads ignored their errors.
- conflicts-with-framework: NONE.
- ambiguities: [INFERRED] The URL limit is the reason a long .in() fails; not reproduced against production. assetReadout left as documented.

## FOUR-LAYER
1. build-structure: the shared fetchAllPagedIn helper; the coaching loader owns its own split so no caller can forget.
2. operational-effect: a rep with hundreds of calls still sees every badge and signal.
3. composition: same rows, same order of results; callers unchanged.
4. UI: none.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-10T01:21:11Z",
    "why_it_governs": "Each read was traced in the code before a change.",
    "how_this_build_will_embody_it": "record."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-10T01:21:11Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at and compared byte-for-byte with HEAD."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-10T01:21:11Z",
    "why_it_governs": "Outside view: what a client sees in a demo — a lost pitch, a wrong count, a page that never changes.",
    "how_this_build_will_embody_it": "why."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-10T01:21:11Z",
    "why_it_governs": "Holistic: the read layer's fixes serve every board that reads them (Breakdown, rubric screens).",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-10T01:21:11Z",
    "why_it_governs": "Rep flow: the rep opens their calls list; every call shows its badge and signals however many there are.",
    "how_this_build_will_embody_it": "layers."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-10T01:21:11Z",
    "why_it_governs": "Fourteenth item of the urgent review: a sweep of every .in(subject) read in src, each one classified.",
    "how_this_build_will_embody_it": "record."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-10T01:21:11Z",
    "why_it_governs": "No external config: both paths use the existing route and profile flag.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-10T01:21:11Z",
    "why_it_governs": "Ground-up: the shared paging helper first, then each read that uses a list of ids.",
    "how_this_build_will_embody_it": "record."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-10T01:21:11Z",
    "why_it_governs": "One split owned by the loader instead of copied into each caller; the helper is the single source.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-12-10T01:21:11Z",
    "why_it_governs": "No event or row semantics changed; reads only.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-10T01:21:11Z",
    "why_it_governs": "Erasure unaffected: no data path changed.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-10T01:21:11Z",
    "why_it_governs": "Understanding gate unaffected, verdict: no problem surfacing changes.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-10T01:21:11Z",
    "why_it_governs": "Guide-don't-overtake unaffected: no AI.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-10T01:21:11Z",
    "why_it_governs": "Unaffected: read paths only; no AI.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-10T01:21:11Z",
    "why_it_governs": "Unaffected: display only.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-12-10T01:21:11Z",
    "why_it_governs": "Checklist run; no founder decision was needed (no choice among courses).",
    "how_this_build_will_embody_it": "request."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-10T01:21:11Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-10T01:21:11Z",
    "why_it_governs": "Citations require a session read; every cited § and A is in this manifest.",
    "how_this_build_will_embody_it": "Every § and A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-10T01:21:11Z",
    "why_it_governs": "Both new tests fail with their fix removed.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-10T01:21:11Z",
    "why_it_governs": "Reachable: both tests run in the web npm run check and CI.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-10T01:21:11Z",
    "why_it_governs": "'Verified' means the named commands with exit codes.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A35",
    "source_file": "ThinkerThinker.md",
    "line_range": "900-919",
    "read_at": "2026-12-10T01:21:11Z",
    "why_it_governs": "Named the reliance: the URL limit as the failure cause, inferred not reproduced.",
    "how_this_build_will_embody_it": "ambiguities."
  },
  {
    "id": "A39",
    "source_file": "ThinkerThinker.md",
    "line_range": "1026-1041",
    "read_at": "2026-12-10T01:21:11Z",
    "why_it_governs": "AI surface unaffected: read and display only.",
    "how_this_build_will_embody_it": "scope."
  }
]
```
