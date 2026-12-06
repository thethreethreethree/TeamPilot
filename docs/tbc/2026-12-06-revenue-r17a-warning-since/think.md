---
started_at: 2026-12-06T06:05:34Z
trigger: Feature-menu check (f7742d4): Revenue line 17 (deal warnings, Gong F20.5) PARTIAL - a warning doesn't show when it was raised.
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - Each deal warning says how long it has been on the nightly record

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: revenue/warningSince.ts (pure: walk back consecutive nightly snapshots from the newest; a missed night ends the run; a warning absent from the newest snapshot is 'not on the last nightly check'; a newest snapshot older than yesterday claims nothing). GET /api/coach/remote/prospects/:pid/warning-history (caller's client, last 90 days of the company's own calendar, newest first; failed snapshot or time-zone read = 500). WarningSince.tsx hook + line under each warning on the deal panel's Warnings tab; a failed read is said once. Tests: rule 4, route 3, render 3.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: A23: close PARTIAL rows that need no founder decision.
- why-this-problem-exists: A rep or manager looking at 'gone quiet' can't tell a warning raised last night from one ignored for three weeks, and that difference is what decides whether to act now.
- record-consulted: 0382 deal_warning_snapshots already stores one row per deal per company-day with that day's dealRisk reasons (revenue/daily.ts snapshotRows, dayIn), and its select RLS gives the rep their own deals and a manager the reps the tree allows; so no new table and no migration.
- conflicts-with-framework: NONE.
- ambiguities: The tab's warnings are computed live in the browser, the snapshot's by the nightly job; a warning live now but not in the newest snapshot is worded 'Not on the last nightly check' rather than 'new today', because the two can differ by a few hours [INFERRED: daily.ts runs once per company-day]. A night the job didn't run ends the run, so the wording is 'on every nightly check since', never 'since' alone.

## FOUR-LAYER
1. build-structure: one pure rule, one read route, one small client file; no schema change.
2. operational-effect: production has 21 snapshots over 7 nights for 3 deals, newest 2026-12-06 [OBSERVED read-only counts], so the line has data to show now.
3. composition: the Warnings tab keeps its words and fixes; the line sits under each; deal-drivers and the nightly job are untouched.
4. UI: one muted line per warning; one muted line when the read fails.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-06T06:09:13Z",
    "why_it_governs": "Understand first: read the snapshot table, its writer and its RLS before building, which showed the history already exists and no migration is needed.",
    "how_this_build_will_embody_it": "0382, revenue/daily.ts, deal-drivers route."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-06T06:09:13Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at, after started_at."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-06T06:09:13Z",
    "why_it_governs": "Outside view: a manager deciding what to chase first asks 'how long has this been like this?'; a warning with no age reads the same on day 1 and day 30.",
    "how_this_build_will_embody_it": "why."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-06T06:09:13Z",
    "why_it_governs": "Holistic: read-only over an existing table through the caller's client; the nightly writer, drivers and agents are untouched.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-06T06:09:13Z",
    "why_it_governs": "Traced: open a deal -> Warnings tab -> each warning with its fix and 'On every nightly check since Dec 4' -> the rep decides to act; a failed read says so.",
    "how_this_build_will_embody_it": "render test."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-06T06:09:13Z",
    "why_it_governs": "Taken from the menu check's PARTIAL list, because line 17 needed no founder decision; the silent time-zone fallback in deal-drivers is noted in findings.",
    "how_this_build_will_embody_it": "f7742d4."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-06T06:09:13Z",
    "why_it_governs": "Depends on the nightly job running in production: confirmed by today's snapshot rows (newest 2026-12-06), so nothing waits on outside config.",
    "how_this_build_will_embody_it": "probe counts."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-06T06:09:13Z",
    "why_it_governs": "Not an audit build: a read over an existing table on the presentation layer.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-06T06:09:13Z",
    "why_it_governs": "The warnings shown are dealRisk's verdict, and the snapshots are that same verdict stored nightly; warningSince only dates it and never judges a warning again.",
    "how_this_build_will_embody_it": "daily.ts snapshotRows."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-12-06T06:09:13Z",
    "why_it_governs": "Snapshots are append-only rows, one per deal per day; nothing is updated, so a warning's history is the record itself.",
    "how_this_build_will_embody_it": "0382."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-06T06:09:13Z",
    "why_it_governs": "Snapshots hold warning codes and amounts, never a customer's words, so erasure has nothing to remove here.",
    "how_this_build_will_embody_it": "0382 columns."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-06T06:09:13Z",
    "why_it_governs": "No problem surfaced by the System.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-06T06:09:13Z",
    "why_it_governs": "Not a suggestion surface: the age of a warning, so the person chooses what to do.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-06T06:09:13Z",
    "why_it_governs": "Claims only what the record shows: a gap or stale record makes no claim, never a guessed date.",
    "how_this_build_will_embody_it": "warningSince tests."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-06T06:09:13Z",
    "why_it_governs": "No metric changes: a date shown beside existing warnings, nothing counted.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-12-06T06:09:13Z",
    "why_it_governs": "Checklist run; no founder decision needed.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-06T06:09:13Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-06T06:09:13Z",
    "why_it_governs": "Citations require a session read.",
    "how_this_build_will_embody_it": "Every § and A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-06T06:09:13Z",
    "why_it_governs": "Each rule fails a test when removed: 6 of 6 mutations caught.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-06T06:09:13Z",
    "why_it_governs": "Reachable: the line sits on the Warnings tab of every deal panel that has warnings.",
    "how_this_build_will_embody_it": "RemotePipeline.tsx DealWarnings."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-06T06:09:13Z",
    "why_it_governs": "'Verified' means npm run check, named.",
    "how_this_build_will_embody_it": "Ran npm run check before commit."
  },
  {
    "id": "A35",
    "source_file": "ThinkerThinker.md",
    "line_range": "900-919",
    "read_at": "2026-12-06T06:09:13Z",
    "why_it_governs": "Named the reliance: the nightly job writing one row per deal per company-day, and the snapshots' RLS deciding who sees which deal's history (probed: rep 7 rows, other non-manager 0).",
    "how_this_build_will_embody_it": "probe."
  },
  {
    "id": "A39",
    "source_file": "ThinkerThinker.md",
    "line_range": "1026-1041",
    "read_at": "2026-12-06T06:09:13Z",
    "why_it_governs": "Not an AI surface: dates from stored rows; no model involved.",
    "how_this_build_will_embody_it": "None."
  }
]
```
