---
started_at: 2026-12-06T07:35:40Z
trigger: Revenue menu line 20 PARTIAL after R20a: next steps come from the brief's 5 newest calls, not 'this and last week's calls'.
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - Each next step says which call it came from; one resting on calls over two weeks old says to check it

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: dealSteps.stepSource (pure: newest cited call's day; over RECENT_DAYS=14 is old; unknown dates claim nothing). The brief route returns callDates (the deal's calls' start times) on GET and POST. DealBrief: after each next step's citations, 'from the <date> call', and for an old one '(over 2 weeks ago - check it still stands)' in amber. The brief's call window is unchanged. Tests: lib +2, route +1 assertion, render +1.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: A23: close PARTIAL rows that need no founder decision.
- why-this-problem-exists: A next step read from a call a month ago looked as current as one from yesterday; F20.4's suggestions are meant to come from this and last week's calls, so a rep needs to see when a suggestion is older than that.
- record-consulted: The brief reads the deal's newest calls (loadDealCalls) and is stored once per basis; changing which calls it reads would mark every stored brief stale and change its content. Its citations name the call, and the route already loads each call's start time.
- conflicts-with-framework: NONE.
- ambiguities: Marking rather than hiding old steps: a step from an older call may still be the right next step; hiding it would drop information without the person's say [INFERRED]. The line is marked BUILT with this variant stated. Two weeks counted in whole days from the browser's date [INFERRED: a day's drift at the boundary does not change the advice].

## FOUR-LAYER
1. build-structure: one pure function, one extra field, one small component.
2. operational-effect: a step citing a call 20 days old reads 'from the <date> call (over 2 weeks ago - check it still stands)'; one citing today's call reads 'from the <date> call' [render test].
3. composition: brief content, citations, step decisions and stale detection unchanged; account briefs untouched (no next-step controls).
4. UI: one muted line per step; amber only when old.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-06T08:09:42Z",
    "why_it_governs": "Understand first: read how the brief chooses and stores its calls, which showed changing its window would restale every brief; marking each step's source meets the need without that.",
    "how_this_build_will_embody_it": "dealCalls.ts, 0374."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-06T08:09:42Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at, after started_at."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-06T08:09:42Z",
    "why_it_governs": "Outside view: a rep acting on a month-old 'send pricing' after pricing was already sent looks careless to the customer; the age of a suggestion matters as much as its text.",
    "how_this_build_will_embody_it": "why."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-06T08:09:42Z",
    "why_it_governs": "Holistic: read-only addition; brief writing, storage, staleness and step decisions unchanged.",
    "how_this_build_will_embody_it": "route tests."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-06T08:09:42Z",
    "why_it_governs": "Traced: brief -> next step with 'from the Nov 12 call (over 2 weeks ago - check it still stands)' -> the rep checks it before 'Add as to-do' or 'Not doing'.",
    "how_this_build_will_embody_it": "render test."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-06T08:09:42Z",
    "why_it_governs": "Thought first about hiding versus marking old steps; marking keeps the person in charge of the call.",
    "how_this_build_will_embody_it": "ambiguities."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-06T08:09:42Z",
    "why_it_governs": "No outside setting: app code only.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-06T08:09:42Z",
    "why_it_governs": "Not an audit build: a filter on the presentation layer, resting on the existing filter function.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-06T08:09:42Z",
    "why_it_governs": "One rule (stepSource) decides recent or old; the panel shows its verdict.",
    "how_this_build_will_embody_it": "DealBrief.tsx."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-12-06T08:09:42Z",
    "why_it_governs": "Nothing written: dates are read from the calls each time.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-06T08:09:42Z",
    "why_it_governs": "Call ids and dates only, never words, so erasure is unaffected.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-06T08:09:42Z",
    "why_it_governs": "No problem surfaced by the System.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-06T08:09:42Z",
    "why_it_governs": "The person decides what to do with an old suggestion; the System only says how old it is.",
    "how_this_build_will_embody_it": "UI."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-06T08:09:42Z",
    "why_it_governs": "Honest about freshness: an old suggestion is said to be old; unknown dates claim nothing.",
    "how_this_build_will_embody_it": "lib test."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-06T08:09:42Z",
    "why_it_governs": "No metric changes: a label on existing suggestions.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-12-06T08:09:42Z",
    "why_it_governs": "Checklist run; no founder decision needed.",
    "how_this_build_will_embody_it": "Same scope pattern."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-06T08:09:42Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-06T08:09:42Z",
    "why_it_governs": "Citations require a session read.",
    "how_this_build_will_embody_it": "Every § and A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-06T08:09:42Z",
    "why_it_governs": "Each rule fails a test when removed: 5 of 5.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-06T08:09:42Z",
    "why_it_governs": "Reachable: every deal brief's Next steps.",
    "how_this_build_will_embody_it": "DealBrief.tsx."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-06T08:09:42Z",
    "why_it_governs": "'Verified' means npm run check, named.",
    "how_this_build_will_embody_it": "Ran npm run check before commit."
  },
  {
    "id": "A35",
    "source_file": "ThinkerThinker.md",
    "line_range": "900-919",
    "read_at": "2026-12-06T08:09:42Z",
    "why_it_governs": "Named the reliance: citations naming real calls of the deal (parseDealBrief drops points without them).",
    "how_this_build_will_embody_it": "dealBrief.ts."
  },
  {
    "id": "A39",
    "source_file": "ThinkerThinker.md",
    "line_range": "1026-1041",
    "read_at": "2026-12-06T08:09:42Z",
    "why_it_governs": "Not an AI surface change: dates beside the AI's existing suggestions; no model call added.",
    "how_this_build_will_embody_it": "None."
  }
]
```
