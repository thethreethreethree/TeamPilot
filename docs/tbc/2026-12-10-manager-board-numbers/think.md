---
started_at: 2026-12-09T21:03:47Z
trigger: Founder 2026-12-10 urgent full review before client demos; fourth read-only audit (web manager dashboards).
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - The manager's Coach Assessment board counts every door and pitch, on the viewer's day

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: Web: the board's Day/Week door window uses the viewer's local date (periodStartLocal), as the rep's own screen does; rep_kpi_daily is read in pages past the 1,000-row cap; readPitchPeriod's element and event reads are chunked (100 ids) and paged; 'Score them all' reloads the board; a rep with no counted pitch shows dashes and a sentence instead of zeros and red deltas.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: Founder 2026-12-10 (urgent review; no poorly built product in front of clients).
- why-this-problem-exists: A manager comparing the board with a rep's phone saw different door counts for the same day; larger teams' all-time totals and per-element rates were silently short; scoring finished above a board that still said nothing was scored; a rep who only knocked looked worse than the team on every section.
- record-consulted: [OBSERVED] dashboard route: from = periodStart(period, now) (rolling); readTeamAssessment cut it with from.slice(0, 10) for local_date; one rep_kpi_daily read with no range (max_rows = 1000 in supabase/config.toml). [OBSERVED] readPitchPeriod: one .in(ids) per child table, up to 900 ids, no range. [OBSERVED] coach-assessment/page.tsx rendered UnscoredBacklog without onDone. [OBSERVED] CoachAssessmentBoard drew sectionAverages ?? 0 with a red delta.
- conflicts-with-framework: NONE.
- ambiguities: Not fixed: the Coaching grade column can blank after many quick period toggles (rate limit on /elo, [INFERRED]); Pattern Interrupt's first request uses the wrong scope until the role loads ([INFERRED], minor). Pitch scores keep their rolling window; only the door window moved to the local day.

## FOUR-LAYER
1. build-structure: one paged-read helper (fetchAllPaged) reused; one local-day rule (periodStartLocal) shared with the phone.
2. operational-effect: the board's numbers are complete and match the rep's screen.
3. composition: score the backlog -> the board shows it.
4. UI: dashes and a sentence for a rep with no counted pitch.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-09T21:03:49Z",
    "why_it_governs": "Each finding was traced in the code before a change.",
    "how_this_build_will_embody_it": "record."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-09T21:03:49Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at and compared byte-for-byte with HEAD."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-09T21:03:49Z",
    "why_it_governs": "Outside view: what a client sees in a demo — a lost pitch, a wrong count, a page that never changes.",
    "how_this_build_will_embody_it": "why."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-09T21:03:49Z",
    "why_it_governs": "Holistic: the read layer's fixes serve every board that reads them (Breakdown, rubric screens).",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-09T21:03:49Z",
    "why_it_governs": "Manager flow: open the board, score the backlog, toggle Day/Week, open a rep; each shows the right figures.",
    "how_this_build_will_embody_it": "layers."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-09T21:03:49Z",
    "why_it_governs": "Fourth audit on the surface clients see; findings verified, two recorded as residuals.",
    "how_this_build_will_embody_it": "ambiguities."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-09T21:03:49Z",
    "why_it_governs": "No external config involved; production health flags from the previous build confirmed live.",
    "how_this_build_will_embody_it": "findings."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-09T21:03:49Z",
    "why_it_governs": "Ground-up: storage keys first, then the recorder lifecycle, then the screen.",
    "how_this_build_will_embody_it": "record."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-09T21:03:49Z",
    "why_it_governs": "One rule for the local day (periodStartLocal), consumed rather than re-derived.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-12-09T21:03:49Z",
    "why_it_governs": "No event or row semantics changed; deferral keeps the pitch's status and attempt count.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-09T21:03:49Z",
    "why_it_governs": "Erasure unaffected: no data path changed.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-09T21:03:49Z",
    "why_it_governs": "Understanding gate unaffected, verdict: no problem surfacing changes.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-09T21:03:49Z",
    "why_it_governs": "Guide-don't-overtake unaffected: no AI.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-09T21:03:49Z",
    "why_it_governs": "Control window unaffected, verdict: no AI is called.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-09T21:03:49Z",
    "why_it_governs": "Measurement unaffected: display only.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-12-09T21:03:49Z",
    "why_it_governs": "Checklist run; no founder decision was needed (no choice among courses).",
    "how_this_build_will_embody_it": "request."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-09T21:03:49Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-09T21:03:49Z",
    "why_it_governs": "Citations require a session read; every cited § and A is in this manifest.",
    "how_this_build_will_embody_it": "Every § and A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-09T21:03:49Z",
    "why_it_governs": "Each new test fails if its fix is reverted (2,500-row and 5,000-row reads, the today parameter, the no-pitch line).",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-09T21:03:49Z",
    "why_it_governs": "Reachable: mobile tests run in the app's npm test and CI.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-09T21:03:49Z",
    "why_it_governs": "'Verified' means the named commands with exit codes.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A35",
    "source_file": "ThinkerThinker.md",
    "line_range": "900-919",
    "read_at": "2026-12-09T21:03:49Z",
    "why_it_governs": "Named the reliance: the viewer's browser date stands for the team's day; a date more than ~a day off is ignored.",
    "how_this_build_will_embody_it": "ambiguities."
  },
  {
    "id": "A39",
    "source_file": "ThinkerThinker.md",
    "line_range": "1026-1041",
    "read_at": "2026-12-09T21:03:49Z",
    "why_it_governs": "AI surface unaffected: read and display only.",
    "how_this_build_will_embody_it": "scope."
  }
]
```
