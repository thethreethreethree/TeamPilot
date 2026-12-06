---
started_at: 2026-12-06T18:11:41Z
trigger: OPEN.md rss-p16 (search's score, scorecard, length and stat filters apply only within the newest 200 calls) and the 2026-12-01 pre-Zoom audit (after a Macro Mode call the only link out is Back to recordings).
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - Search looks past the newest 200 calls; the next call is one tap from the last

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: search.ts: with a filter applied after the read, coaching_sessions is read in pages of 201 (range, newest first, id tie-break) up to 10 pages; each page's scores and stats are read and filtered; truncated only when more than 200 matched; reaching the page limit with calls left marks the search narrower. Without such a filter: one page, as before. SessionDetailView (Macro Mode, finished call): Start the next call beside Back to recordings, for the call's own rep only. Tests: search +4, Macro view +1.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: A23: close open residuals that need no founder decision.
- why-this-problem-exists: A manager filtering by score or scorecard saw only matches among the newest 200 calls, and was told 'showing the newest 200' when fewer had matched, so older calls looked absent. A rep finishing a call in Macro Mode had to go through Recordings to start the next one.
- record-consulted: Search: the post-filters ran over sessions.slice(0, 200) (search.ts step 4, before this change). Macro view: one link, to Recordings (SessionDetailView).
- conflicts-with-framework: NONE.
- ambiguities: The page limit (10 pages, about 2,000 calls) is a cost bound; beyond it the page already tells the manager to narrow by rep, channel or date.

## FOUR-LAYER
1. build-structure: one page reader and one matcher; the loop is the only new control flow.\n2. operational-effect: an older match is found; the truncation note is true.\n3. composition: saved-search follow, export and global search share runCallSearch and its result shape.\n4. UI: one existing note; one new button in the brand style.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-06T18:11:42Z",
    "why_it_governs": "Understand first: the filters were correct; they ran on too few calls, and the truncation note described the read, not the matches.",
    "how_this_build_will_embody_it": "search.ts step 4."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-06T18:11:42Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at, after started_at."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-06T18:11:42Z",
    "why_it_governs": "Outside view: 'showing the newest 200' beside 3 results reads as a contradiction to a manager.",
    "how_this_build_will_embody_it": "why."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-06T18:11:42Z",
    "why_it_governs": "Holistic: every runCallSearch caller keeps its shape; reads stay on the caller's client.",
    "how_this_build_will_embody_it": "tests."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-06T18:11:42Z",
    "why_it_governs": "Traced: rep ends a call -> Macro result page -> Start the next call -> Today; manager filters by score -> older match listed.",
    "how_this_build_will_embody_it": "render and search tests."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-06T18:11:42Z",
    "why_it_governs": "Thought first about cost: paging only when a filter needs it, bounded at 10 pages, and said when it stops.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-06T18:11:42Z",
    "why_it_governs": "No outside setting: app code only.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-06T18:11:42Z",
    "why_it_governs": "Follows the 2026-12-06 ground-up audit; these close two open residuals from the record.",
    "how_this_build_will_embody_it": "docs/audits/2026-12-06-ground-up-audit-since-11-30.md."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-06T18:11:42Z",
    "why_it_governs": "Whether a call matches is decided once (matchPage, the same filters as before); the loop consumes its rows.",
    "how_this_build_will_embody_it": "search.ts."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-12-06T18:11:42Z",
    "why_it_governs": "Append-only kept, verdict: read-only changes; nothing written.",
    "how_this_build_will_embody_it": "diff."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-06T18:11:42Z",
    "why_it_governs": "Erasure unaffected, verdict: no stored data added or kept.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-06T18:11:42Z",
    "why_it_governs": "No problem surfaced by the System.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-06T18:11:42Z",
    "why_it_governs": "Nothing decided for the person: the rep chooses whether to start the next call.",
    "how_this_build_will_embody_it": "UI."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-06T18:11:42Z",
    "why_it_governs": "Honest surface: the result count and its notes now describe what was searched.",
    "how_this_build_will_embody_it": "search tests."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-06T18:11:42Z",
    "why_it_governs": "Measurement unaffected, verdict: search lists calls; no metric changes.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-12-06T18:11:42Z",
    "why_it_governs": "Checklist run; no founder decision needed: both are defects in built rows.",
    "how_this_build_will_embody_it": "OPEN.md."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-06T18:11:42Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-06T18:11:42Z",
    "why_it_governs": "Citations require a session read.",
    "how_this_build_will_embody_it": "Every § and A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-06T18:11:42Z",
    "why_it_governs": "The rule fails a test when removed: 6 of 6 mutants.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-06T18:11:42Z",
    "why_it_governs": "Reachable, verdict: Remote Sales → Search and a finished call's page in Macro Mode.",
    "how_this_build_will_embody_it": "search/page.tsx, SessionDetailView."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-06T18:11:42Z",
    "why_it_governs": "'Verified' means npm run check, named.",
    "how_this_build_will_embody_it": "Ran npm run check before commit."
  },
  {
    "id": "A35",
    "source_file": "ThinkerThinker.md",
    "line_range": "900-919",
    "read_at": "2026-12-06T18:11:42Z",
    "why_it_governs": "Named the reliance: PostgREST range() with a stable order (started_at, then id) returns disjoint pages.",
    "how_this_build_will_embody_it": "search.ts."
  },
  {
    "id": "A39",
    "source_file": "ThinkerThinker.md",
    "line_range": "1026-1041",
    "read_at": "2026-12-06T18:11:42Z",
    "why_it_governs": "Not an AI surface change, verdict: no model call.",
    "how_this_build_will_embody_it": "None."
  }
]
```
