---
started_at: 2026-12-06T12:41:53Z
trigger: OPEN.md 2026-12-01 pre-Zoom Coaching review: WeeklyRoutine and UnscoredBacklog ignore the ?team= picker.
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - This week's coaching and the unscored backlog follow the team picker

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: teamFromRequest takes a parameter name. disputes GET and pitch-score backfill GET/POST read ?team= (backfill narrows candidates by agent_id, so Score them all scores what the count shows); assignments reads &of= beside team=1. WeeklyRoutine({team}) and UnscoredBacklog({team}) pass it; the Coaching page gives both the picked team. Tests: backfill +2, disputes +2, assignments route (new, 3), WeeklyRoutine +1, teamScope +1.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: A23: close open residuals that need no founder decision.
- why-this-problem-exists: With a team picked, every Coaching panel showed that team except the routine at the top and the backlog: a manager looking at one team saw counts and a Score button for the whole company.
- record-consulted: Same narrowing as skipped-calls, coaching-inbox and the stats panels (teamScope.ts, 2026-11-26) [OBSERVED, code]. Narrowing only: each route applies the caller's own access first.
- conflicts-with-framework: NONE.
- ambiguities: A session with no agent_id is left out of a team's backlog (it belongs to no rep); the whole-company count still has it.

## FOUR-LAYER
1. build-structure: the existing teamScope helper, one optional parameter.\n2. operational-effect: the routine and backlog count the picked team; Score them all scores that team.\n3. composition: no team = exactly as before; other panels unchanged.\n4. UI: none changed.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-06T12:41:54Z",
    "why_it_governs": "Understand first: the page held the team in state and passed it to every panel but these two; their routes had no team input.",
    "how_this_build_will_embody_it": "coaching/page.tsx."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-06T12:41:54Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at, after started_at."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-06T12:41:54Z",
    "why_it_governs": "Outside view: a manager switching to another manager's team expects every number on the page to switch with it.",
    "how_this_build_will_embody_it": "why."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-06T12:41:54Z",
    "why_it_governs": "Holistic: without a team every route behaves exactly as before; Sales Coach's backlog (no team prop) unchanged.",
    "how_this_build_will_embody_it": "tests without team."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-06T12:41:54Z",
    "why_it_governs": "Traced: pick team -> routine counts that team -> Score them all scores that team -> routine re-counts (onDone remount).",
    "how_this_build_will_embody_it": "WeeklyRoutine, UnscoredBacklog."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-06T12:41:54Z",
    "why_it_governs": "Thought first: the POST must narrow with the GET, or the button would spend on calls the count didn't show.",
    "how_this_build_will_embody_it": "backfill resolve."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-06T12:41:54Z",
    "why_it_governs": "No outside setting: database and app code only.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-06T12:41:54Z",
    "why_it_governs": "Follows the 2026-12-06 ground-up audit; this closes a gap found by its sweep.",
    "how_this_build_will_embody_it": "docs/audits/2026-12-06-ground-up-audit-since-11-30.md."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-06T12:41:54Z",
    "why_it_governs": "Who is on a team is decided once by teamFromRequest (tree check + reportsOf); each route consumes its members set.",
    "how_this_build_will_embody_it": "teamScope.ts."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-12-06T12:41:54Z",
    "why_it_governs": "Append-only untouched, verdict: reads are narrowed; scoring writes the same pitch_scores rows as before.",
    "how_this_build_will_embody_it": "backfill."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-06T12:41:54Z",
    "why_it_governs": "Erasure unaffected, verdict: no new stored data; team ids are query parameters only.",
    "how_this_build_will_embody_it": "routes."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-06T12:41:54Z",
    "why_it_governs": "No problem surfaced by the System.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-06T12:41:54Z",
    "why_it_governs": "Nothing decided for the person: the manager's rename is applied as they meant it.",
    "how_this_build_will_embody_it": "UI."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-06T12:41:54Z",
    "why_it_governs": "Honest failure: a refused or unreadable team is a 4xx/5xx with its reason, never an empty count.",
    "how_this_build_will_embody_it": "route tests."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-06T12:41:54Z",
    "why_it_governs": "Measurement unaffected, verdict: counts are narrowed views of the same queues; no metric definition changes.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-12-06T12:41:54Z",
    "why_it_governs": "Checklist run; no founder decision needed: a defect in a built row, fixed in its own terms.",
    "how_this_build_will_embody_it": "Same scope pattern."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-06T12:41:54Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-06T12:41:54Z",
    "why_it_governs": "Citations require a session read.",
    "how_this_build_will_embody_it": "Every § and A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-06T12:41:54Z",
    "why_it_governs": "The rule fails a test when removed: 5 of 5 mutants.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-06T12:41:54Z",
    "why_it_governs": "Reachable, verdict: Remote Sales → Coaching, team picker at the top.",
    "how_this_build_will_embody_it": "coaching/page.tsx."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-06T12:41:54Z",
    "why_it_governs": "'Verified' means npm run check, named.",
    "how_this_build_will_embody_it": "Ran npm run check before commit."
  },
  {
    "id": "A35",
    "source_file": "ThinkerThinker.md",
    "line_range": "900-919",
    "read_at": "2026-12-06T12:41:54Z",
    "why_it_governs": "Named the reliance: coaching_sessions.agent_id is the call's rep (0070), the same id the tree and teams use.",
    "how_this_build_will_embody_it": "0070."
  },
  {
    "id": "A39",
    "source_file": "ThinkerThinker.md",
    "line_range": "1026-1041",
    "read_at": "2026-12-06T12:41:54Z",
    "why_it_governs": "Not an AI surface change, verdict: the same scorer runs on a narrower set; no prompt or model change.",
    "how_this_build_will_embody_it": "None."
  }
]
```
