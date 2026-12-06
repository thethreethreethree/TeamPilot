---
started_at: 2026-12-06T11:39:09Z
trigger: OPEN.md 2026-11-30 revenue-p12 review: global search doesn't list deals the reader only co-owns.
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - Global search lists deals you co-own

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: /api/search adds co-owned matches the way the pipeline does: coOwnedDealIds (0395 rss_co_owned_deals), then a service-role read pinned to the caller's company and those ids (max 150), name/organization match, deduped against the caller's own results, 20 total. A failed check or read sets revenueFailed. Route tests +3.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: A23: close open residuals that need no founder decision.
- why-this-problem-exists: A co-owner (founder picker 2026-11-28) sees and opens co-owned deals on the pipeline, but searching the deal's name found nothing: two screens disagreeing about what the person can see.
- record-consulted: Pipeline route reads co-owned deals with the same two steps (prospects/route.ts); RemotePipeline opens ?p= of a co-owned deal (boardSelected looks in coOwned) [OBSERVED, code].
- conflicts-with-framework: NONE.
- ambiguities: Co-owned deals beyond the first 150 ids aren't searched, the same cap as the pipeline.

## FOUR-LAYER
1. build-structure: the pipeline's check reused; one helper in the route.\n2. operational-effect: searching a co-owned deal's name finds it and opens it.\n3. composition: own results first, duplicates dropped; other result kinds unchanged.\n4. UI: none changed.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-06T11:39:10Z",
    "why_it_governs": "Understand first: search reads through the caller's RLS; co-owners reach deals only through the checked service-role read.",
    "how_this_build_will_embody_it": "search/route.ts, prospects/route.ts."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-06T11:39:10Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at, after started_at."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-06T11:39:10Z",
    "why_it_governs": "Outside view: a co-owner searching their deal's name and finding nothing would think it's gone.",
    "how_this_build_will_embody_it": "why."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-06T11:39:10Z",
    "why_it_governs": "Holistic: only deal results change; RLS reads, calls, files and the empty shape untouched.",
    "how_this_build_will_embody_it": "route tests."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-06T11:39:10Z",
    "why_it_governs": "Traced: search name -> deal result -> pipeline?p= -> co-owned panel opens read only.",
    "how_this_build_will_embody_it": "RemotePipeline.tsx:212."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-06T11:39:10Z",
    "why_it_governs": "Thought first: the service role bypasses RLS, so the read is pinned to company and to the checked ids, never the term alone.",
    "how_this_build_will_embody_it": "route test asserts both pins."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-06T11:39:10Z",
    "why_it_governs": "No outside setting: database and app code only.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-06T11:39:10Z",
    "why_it_governs": "Follows the 2026-12-06 ground-up audit; this closes a gap found by its sweep.",
    "how_this_build_will_embody_it": "docs/audits/2026-12-06-ground-up-audit-since-11-30.md."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-06T11:39:10Z",
    "why_it_governs": "Who co-owns is decided once by rss_co_owned_deals (coOwnedDealIds); search consumes its ids, never re-derives co-ownership.",
    "how_this_build_will_embody_it": "dealSplits.ts."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-12-06T11:39:10Z",
    "why_it_governs": "Append-only untouched, verdict: a read path only; no row is written or rewritten.",
    "how_this_build_will_embody_it": "route."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-06T11:39:10Z",
    "why_it_governs": "Erasure unaffected, verdict: deal names are read live from the current view; nothing is cached or copied.",
    "how_this_build_will_embody_it": "route."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-06T11:39:10Z",
    "why_it_governs": "No problem surfaced by the System.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-06T11:39:10Z",
    "why_it_governs": "Nothing decided for the person: the manager's rename is applied as they meant it.",
    "how_this_build_will_embody_it": "UI."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-06T11:39:10Z",
    "why_it_governs": "Honest failure: a failed co-owner check or read sets revenueFailed, never 'none'.",
    "how_this_build_will_embody_it": "route test."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-06T11:39:10Z",
    "why_it_governs": "Measurement unaffected, verdict: a saved filter is navigation, not a metric; nothing counted changes.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-12-06T11:39:10Z",
    "why_it_governs": "Checklist run; no founder decision needed: a defect in a built row, fixed in its own terms.",
    "how_this_build_will_embody_it": "Same scope pattern."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-06T11:39:10Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-06T11:39:10Z",
    "why_it_governs": "Citations require a session read.",
    "how_this_build_will_embody_it": "Every § and A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-06T11:39:10Z",
    "why_it_governs": "The rule fails a test when removed: the company and id pins and the failure flag each have an assertion.",
    "how_this_build_will_embody_it": "route tests."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-06T11:39:10Z",
    "why_it_governs": "Reachable, verdict: deal results show on the Search page and open in the pipeline.",
    "how_this_build_will_embody_it": "dashboard/search/page.tsx."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-06T11:39:10Z",
    "why_it_governs": "'Verified' means npm run check, named.",
    "how_this_build_will_embody_it": "Ran npm run check before commit."
  },
  {
    "id": "A35",
    "source_file": "ThinkerThinker.md",
    "line_range": "900-919",
    "read_at": "2026-12-06T11:39:10Z",
    "why_it_governs": "Named the reliance: rss_co_owned_deals returns only the caller's company's current splits (0395).",
    "how_this_build_will_embody_it": "0395."
  },
  {
    "id": "A39",
    "source_file": "ThinkerThinker.md",
    "line_range": "1026-1041",
    "read_at": "2026-12-06T11:39:10Z",
    "why_it_governs": "Not an AI surface change, verdict: a name search; no model call.",
    "how_this_build_will_embody_it": "None."
  }
]
```
