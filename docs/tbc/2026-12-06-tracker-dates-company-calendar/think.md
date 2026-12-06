---
started_at: 2026-12-06T16:44:30Z
trigger: OPEN.md 2026-12-01 pre-Zoom tracker review: a tracker's start/end dates were read as UTC midnight, so a US tracker ending Dec 1 stopped counting in the afternoon of Dec 1.
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - Tracker start and end dates are the company's calendar days

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: trackers.ts: dayInZone, and trackerAppliesTo places a call on the company's day (timeZone, default UTC). Live keyword and smart scans read companies.timezone when a tracker is dated. The create/publish backfill reads a day wider each side and places each call. Adoption (one tracker and the board) and the coverage share pass the zone. GET returns the company's today; the list's ended/scheduled label uses it. Tests: unit +2, scans +2, adoption +1, route backfill +1 (rewritten), GET today +1.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: A23: close open residuals that need no founder decision; this one's answer was already on record (companies.timezone).
- why-this-problem-exists: A manager's dates are days on their own calendar. Read as UTC days, a New York tracker stopped counting at 7 pm on its last day and started at 7 pm the evening before, so adoption and coverage counted the wrong calls at both edges.
- record-consulted: Production on 2026-12-01: 0 trackers, 0 dated; 1 of 25 companies is not UTC (counts only) [OBSERVED]. Nothing stored changes; only how dates are compared.
- conflicts-with-framework: NONE.
- ambiguities: None: the zone is the one the schedule already uses for today (src/lib/schedule/settings.ts).

## FOUR-LAYER
1. build-structure: one function decides the day (trackerAppliesTo); every reader passes the zone to it.\n2. operational-effect: a call at 22:00 New York on the last day counts; 00:30 the next day doesn't.\n3. composition: UTC companies (24 of 25) unchanged; the default is UTC.\n4. UI: the list's ended label matches when counting stops.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-06T16:44:31Z",
    "why_it_governs": "Understand first: the bug was the comparison, not the stored dates; day strings were compared against UTC instants.",
    "how_this_build_will_embody_it": "trackers.ts trackerAppliesTo."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-06T16:44:31Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at, after started_at."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-06T16:44:31Z",
    "why_it_governs": "Outside view: a US manager reading 'ends Dec 1' means through Dec 1 evening, not until 7 pm.",
    "how_this_build_will_embody_it": "why."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-06T16:44:31Z",
    "why_it_governs": "Holistic: every reader of tracker dates found and passed the zone (scans, backfill, adoption x2, coverage, list label).",
    "how_this_build_will_embody_it": "grep trackerAppliesTo."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-06T16:44:31Z",
    "why_it_governs": "Traced: manager sets dates -> calls counted in scans -> adoption and coverage -> list says ended on the right day.",
    "how_this_build_will_embody_it": "tests."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-06T16:44:31Z",
    "why_it_governs": "Thought first about the backfill: its SQL range used UTC bounds, so it is widened a day and each call is placed after.",
    "how_this_build_will_embody_it": "route test."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-06T16:44:31Z",
    "why_it_governs": "No outside setting: companies.timezone is in the database, default UTC.",
    "how_this_build_will_embody_it": "settings.ts."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-06T16:44:31Z",
    "why_it_governs": "Follows the 2026-12-06 ground-up audit; this closes an open residual from the record.",
    "how_this_build_will_embody_it": "docs/audits/2026-12-06-ground-up-audit-since-11-30.md."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-06T16:44:31Z",
    "why_it_governs": "Whether a tracker applies to a call is decided once (trackerAppliesTo); every consumer passes the zone and branches on its answer.",
    "how_this_build_will_embody_it": "trackers.ts."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-12-06T16:44:31Z",
    "why_it_governs": "Append-only kept, verdict: no schema change and no stored row is edited; only the comparison changed.",
    "how_this_build_will_embody_it": "diff."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-06T16:44:31Z",
    "why_it_governs": "Erasure unaffected, verdict: tracker dates and zones hold no customer personal data.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-06T16:44:31Z",
    "why_it_governs": "No problem surfaced by the System.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-06T16:44:31Z",
    "why_it_governs": "Nothing decided for the person: the manager's own dates are applied as they meant them.",
    "how_this_build_will_embody_it": "UI."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-06T16:44:31Z",
    "why_it_governs": "Honest surface: the ended label and the counts now agree on the same day.",
    "how_this_build_will_embody_it": "GET test."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-06T16:44:31Z",
    "why_it_governs": "Measurement corrected, verdict: adoption and coverage now count only calls inside the manager's real dates.",
    "how_this_build_will_embody_it": "adoption test."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-12-06T16:44:31Z",
    "why_it_governs": "Checklist run; no founder decision needed: the answer was already on record in OPEN.md.",
    "how_this_build_will_embody_it": "OPEN.md."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-06T16:44:31Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-06T16:44:31Z",
    "why_it_governs": "Citations require a session read.",
    "how_this_build_will_embody_it": "Every § and A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-06T16:44:31Z",
    "why_it_governs": "The rule fails a test when removed: 6 of 6 mutants.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-06T16:44:31Z",
    "why_it_governs": "Reachable, verdict: Remote Sales trackers list, adoption panels, coverage and every live scan.",
    "how_this_build_will_embody_it": "KeywordTrackers.tsx, routes."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-06T16:44:31Z",
    "why_it_governs": "'Verified' means npm run check, named.",
    "how_this_build_will_embody_it": "Ran npm run check before commit."
  },
  {
    "id": "A35",
    "source_file": "ThinkerThinker.md",
    "line_range": "900-919",
    "read_at": "2026-12-06T16:44:31Z",
    "why_it_governs": "Named the reliance: companies.timezone is a valid IANA zone; a bad one falls back to the UTC day (tested).",
    "how_this_build_will_embody_it": "dayInZone test."
  },
  {
    "id": "A39",
    "source_file": "ThinkerThinker.md",
    "line_range": "1026-1041",
    "read_at": "2026-12-06T16:44:31Z",
    "why_it_governs": "AI surface unchanged in kind, verdict: the smart scan's AI read now runs for calls inside the local dates.",
    "how_this_build_will_embody_it": "smart scan test."
  }
]
```
