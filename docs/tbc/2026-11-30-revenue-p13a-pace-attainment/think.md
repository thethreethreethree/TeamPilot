---
started_at: 2026-11-30T00:51:00Z
trigger: Founder picker "Forecast depth (Recommended)" (revenue plan Phase 13a; Gong F22.9, F23.7).
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - Forecast pace, CSV, attainment

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: forecast.ts pace() and attainment(); the forecast route returns targets for five quarters; ForecastBoard pace line, CSV, attainment table; tests.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: pace to target, the board as CSV, attainment over four quarters.
- why-this-problem-exists: the board showed a quarter in isolation.
- record-consulted: forecast.ts, the forecast route, ForecastBoard.tsx, toCsv/csvSafe.
- conflicts-with-framework: NONE.
- ambiguities: NONE.

## FOUR-LAYER
1. build-structure: two pure functions on the existing metrics.
2. operational-effect: ahead/behind pace in money; a CSV of the board; four quarters of attainment.
3. synergetic-comp: the same share-based won as every other column.
4. surface: one line under Closed won; a button; a folded table.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-11-30T00:52:00Z",
    "why_it_governs": "Understand first: the forecast board had won, open, Commit, Best case, target and last quarter's accuracy, but no pace to target, no export, and no view of attainment over time (gap scan: F22.9, F23.7 partial).",
    "how_this_build_will_embody_it": "Clips share the transcript only; audio only for a whole, untrimmed call; trimmed lines never show."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-11-30T00:52:00Z",
    "why_it_governs": "The methodology must be in the working tree and read this session before building.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at, after started_at."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-11-30T00:52:00Z",
    "why_it_governs": "Holistic: a hidden score read as 'not scored' would have let the re-score path replace it unarchived, and the panel offer a scoring run — both closed.",
    "how_this_build_will_embody_it": "The public route applies hiddenFrom, active trims and the lines loader the call page uses."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-11-30T00:52:00Z",
    "why_it_governs": "Four layers: an admin picks per scorecard on Settings (Sales Coach) and Protection (Remote Sales); a restricted result carries a badge; a hidden one says it's scored and who sees it.",
    "how_this_build_will_embody_it": "ShareWithCustomer on the call page; /share/[token] page."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-11-30T00:52:00Z",
    "why_it_governs": "Proactive: the manager leaderboard read the whole company regardless of the reporting tree — fixed by the same visibility filter.",
    "how_this_build_will_embody_it": "0399 checks; call_share_views has no viewer columns."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-11-30T00:52:00Z",
    "why_it_governs": "No outside setting; the retention purge fails closed when the library can't be read.",
    "how_this_build_will_embody_it": "OPEN.md founder step; SHARING_OFF_MESSAGE shown in the panel."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-11-30T00:52:00Z",
    "why_it_governs": "Single source: pace and attainment are computed from metrics() — the same won-by-share the board shows — and the route's targets; the CSV is written by the shared formula-safe writer (toCsv).",
    "how_this_build_will_embody_it": "Imported, not re-derived."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-11-30T00:52:00Z",
    "why_it_governs": "Append-only: warning limits are a new row per change (0407).",
    "how_this_build_will_embody_it": "Guard trigger and rules in 0399; probe proves them."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-11-30T00:52:00Z",
    "why_it_governs": "Erasure: the CSV carries numbers and people's names only — no deal or customer names.",
    "how_this_build_will_embody_it": "No customer words stored in 0399."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-11-30T00:52:00Z",
    "why_it_governs": "The Understanding Gate governs surfaced problems; a score visibility setting surfaces none, so no signal threshold applies — stated so the omission is a decision.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-11-30T00:52:00Z",
    "why_it_governs": "Guide, don't overtake: the admin decides; the default keeps today's behaviour.",
    "how_this_build_will_embody_it": "A link is made only on the rep's click and copied by them."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-11-30T00:52:00Z",
    "why_it_governs": "No claim the system can't back: a hidden score is said to exist, never shown.",
    "how_this_build_will_embody_it": "The hidden-score message names who sees it; no number leaves."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-11-30T00:52:00Z",
    "why_it_governs": "Measurement: totals on a rep's board rest only on scores the rep may see.",
    "how_this_build_will_embody_it": "The panel shows views and last open only."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-11-30T00:52:00Z",
    "why_it_governs": "Checklist: decision made by the founder picker (Forecast depth).",
    "how_this_build_will_embody_it": "No picker; built from the plan row (Phase 10)."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-11-30T00:52:00Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-11-30T00:52:00Z",
    "why_it_governs": "Citations require a session read.",
    "how_this_build_will_embody_it": "Every §/A cited here is in this manifest with an in-session read_at."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-11-30T00:52:00Z",
    "why_it_governs": "A lesson must sit in a gate: the route-gate and tenant-pin audits run over the new routes.",
    "how_this_build_will_embody_it": "npm run check includes invariant-audit and rls-audit."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-11-30T00:52:00Z",
    "why_it_governs": "Schema-complete is not built: the setting is on two screens and the badge on the score panel.",
    "how_this_build_will_embody_it": "ShareWithCustomer on the call page."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-11-30T00:52:00Z",
    "why_it_governs": "Verified means the canonical command ran.",
    "how_this_build_will_embody_it": "npm run check, exit code read, before the commit."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-11-30T00:52:00Z",
    "why_it_governs": "Ground-up: the scan is the record-vs-code layer of the audit; its fixes close what it found.",
    "how_this_build_will_embody_it": "docs/audits/2026-11-30-ground-up-audit-rss-revenue-batches.md, layer by layer, with its flag table."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "58-62",
    "read_at": "2026-11-30T00:52:00Z",
    "why_it_governs": "Outside view: the audit reads this session's batches as if someone else built them — no investment in defending the choices made hours earlier.",
    "how_this_build_will_embody_it": "Each layer's flags stated, including the founder-owned ones."
  }
]
```
