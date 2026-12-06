---
started_at: 2026-12-06T12:52:55Z
trigger: OPEN.md 2026-11-30 rss-p14b: learning resources attach to the phone & video rubric only; door scores don't show them.
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - Learning resources on the in-person (door) scorecard

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: 0453: element_resources.rubric ('remote' default | 'in_person', checked). elementResources: RUBRIC_ELEMENTS, isElementOf, Resource.rubric; lowScoreResources filters by the call's scorecard. Route: add takes rubric (default remote), element checked against that scorecard, the five-per-element cap counts per scorecard, remove keeps it. Training editor: Phone & video / In person switch. PitchScorePanel: in-person scores show in-person resources. Tests: route +4, helper +2, panel +1 (and its resources read routed apart).
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: A23: close open residuals that need no founder decision.
- why-this-problem-exists: Door reps (the in-person scorecard) never saw the links managers attach to an element they missed, and the two scorecards reuse ids like intro.who for different questions, so the existing table could not tell them apart.
- record-consulted: Production: 0 resources stored (rolled-back probe) [OBSERVED]; check accepts in_person, refuses others (23514); an insert without rubric defaults to remote.
- conflicts-with-framework: NONE.
- ambiguities: The editor stays on Remote Sales → Training; a door-only manager reaches it there.

## FOUR-LAYER
1. build-structure: one column, one list per scorecard, one filter.\n2. operational-effect: a door score's missed element shows its resources.\n3. composition: phone & video behavior unchanged (default remote).\n4. UI: a two-button switch in the editor.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-06T12:52:56Z",
    "why_it_governs": "Understand first: resources were keyed by element id alone, and the two rubrics share ids with different meanings.",
    "how_this_build_will_embody_it": "rubric.ts vs rubricRemote.ts."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-06T12:52:56Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at, after started_at."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-06T12:52:56Z",
    "why_it_governs": "Outside view: a door rep missing an element gets no help while a phone rep does; a phone link under a door score would be wrong help.",
    "how_this_build_will_embody_it": "why."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-06T12:52:56Z",
    "why_it_governs": "Holistic: phone & video unchanged (default and filter); the 0416 policy is untouched.",
    "how_this_build_will_embody_it": "tests."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-06T12:52:56Z",
    "why_it_governs": "Traced: manager picks In person -> attaches -> door call scored missed -> rep sees the link under the score.",
    "how_this_build_will_embody_it": "render test."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-06T12:52:56Z",
    "why_it_governs": "Thought first about the shared ids: without a scorecard column, extending the list would leak phone links onto door scores.",
    "how_this_build_will_embody_it": "helper test."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-06T12:52:56Z",
    "why_it_governs": "No outside setting: database and app code only.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-06T12:52:56Z",
    "why_it_governs": "Follows the 2026-12-06 ground-up audit; this closes a gap found by its sweep.",
    "how_this_build_will_embody_it": "docs/audits/2026-12-06-ground-up-audit-since-11-30.md."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-06T12:52:56Z",
    "why_it_governs": "Which elements a scorecard has is decided once (RUBRIC_ELEMENTS from the rubric files); route, card and editor consume it.",
    "how_this_build_will_embody_it": "elementResources.ts."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-12-06T12:52:56Z",
    "why_it_governs": "Append-only kept, verdict: a column with a default adds no edit; removal is still a retired row.",
    "how_this_build_will_embody_it": "0453."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-06T12:52:56Z",
    "why_it_governs": "Erasure unaffected, verdict: resources are manager links, not customer data.",
    "how_this_build_will_embody_it": "0416."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-06T12:52:56Z",
    "why_it_governs": "No problem surfaced by the System.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-06T12:52:56Z",
    "why_it_governs": "Nothing decided for the person: the manager's rename is applied as they meant it.",
    "how_this_build_will_embody_it": "UI."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-06T12:52:56Z",
    "why_it_governs": "Honest surface: a door score shows only what applies to its scorecard, nothing borrowed.",
    "how_this_build_will_embody_it": "test."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-06T12:52:56Z",
    "why_it_governs": "Measurement unaffected, verdict: resources are guidance links; no score or metric changes.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-12-06T12:52:56Z",
    "why_it_governs": "Checklist run; no founder decision needed: a defect in a built row, fixed in its own terms.",
    "how_this_build_will_embody_it": "Same scope pattern."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-06T12:52:56Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-06T12:52:56Z",
    "why_it_governs": "Citations require a session read.",
    "how_this_build_will_embody_it": "Every § and A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-06T12:52:56Z",
    "why_it_governs": "The rule fails a test when removed: 5 of 5 mutants.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-06T12:52:56Z",
    "why_it_governs": "Reachable, verdict: Remote Sales → Training (editor) and the session's score panel (card).",
    "how_this_build_will_embody_it": "training/page.tsx, SessionDetailView."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-06T12:52:56Z",
    "why_it_governs": "'Verified' means npm run check, named.",
    "how_this_build_will_embody_it": "Ran npm run check before commit."
  },
  {
    "id": "A35",
    "source_file": "ThinkerThinker.md",
    "line_range": "900-919",
    "read_at": "2026-12-06T12:52:56Z",
    "why_it_governs": "Named the reliance: a score's rubricVersion says which scorecard made it (rubricRegistry: two versions).",
    "how_this_build_will_embody_it": "rubricRegistry.ts."
  },
  {
    "id": "A39",
    "source_file": "ThinkerThinker.md",
    "line_range": "1026-1041",
    "read_at": "2026-12-06T12:52:56Z",
    "why_it_governs": "Not an AI surface change, verdict: links shown under a stored score; no model call.",
    "how_this_build_will_embody_it": "None."
  }
]
```
