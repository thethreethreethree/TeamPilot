---
started_at: 2026-12-06T01:15:30Z
trigger: Gap scan 2026-11-30 (docs/audits/2026-11-30-gong-gap-scan.md:282): F22.3 Submit with note PARTIAL — note refused on purpose (erasure); no monthly split of quarter. Gap recheck 2026-12-03:83: STILL OPEN: monthly split.
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - Forecast month split - Commit and Best case can say how they fall across the quarter's months

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: 0434 forecast_submissions.months + check; forecast.ts monthsOf/splitMatches/splitFromDeals; forecast route accepts, checks and returns months; ForecastBoard split form, prefill and 'By month' line; tests; revenue build order 13c.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: Build toward Gong parity (founder goal); F22.3's split is numbers only, so 0381's no-note rule (erasure) is untouched.
- why-this-problem-exists: A quarter's number said nothing about when the money lands; a manager reading a Commit couldn't tell a back-loaded quarter from an even one without opening every deal.
- record-consulted: forecast_submissions (0376) is append-only, with deals snapshot; 0381 refuses notes. The board's submit form takes one amount. Deals on the board carry closeDate and split shares (0394, shareOf).
- conflicts-with-framework: NONE.
- ambiguities: Optional — a number without a split stays valid [INFERRED: old submissions and quick updates keep working]. The prefill uses the deals the board has (own and co-owned shares), and the person may change it; what's saved is what they typed. Team roll-up by month not built. Methodology read at read_at.

## FOUR-LAYER
1. build-structure: one nullable column with a check; the rule lives in splitMatches with the DB check mirroring it (comments point both ways).
2. operational-effect: a split that adds up is stored; one that doesn't is refused in the form, by the route (400) and by the database (live probe on a temp table built from the live constraint: short, negative, two months and a null month all refused).
3. composition: submitting without a split is unchanged; each new submission is a new row, so 'how it moved' still works; the split shows when anyone opens the number.
4. UI: 'Split by month…' under the amount, three month boxes named by month, 'Fill from my open deals' close dates', 'Don't split', and a plain mismatch message.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-06T01:18:06Z",
    "why_it_governs": "Understand first: read how the inbox counts feedback before exposing it.",
    "how_this_build_will_embody_it": "Record."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-06T01:18:06Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at, after started_at."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-06T01:18:06Z",
    "why_it_governs": "Outside view: a sales manager wants to know if a quarter's Commit lands in month one or month three.",
    "how_this_build_will_embody_it": "Split."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-06T01:18:06Z",
    "why_it_governs": "Holistic: other resources unchanged (publicApi.test 23/23).",
    "how_this_build_will_embody_it": "Suites."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-06T01:18:06Z",
    "why_it_governs": "Four layers checked; listed where keys are made.",
    "how_this_build_will_embody_it": "Panel."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-06T01:18:06Z",
    "why_it_governs": "Proactive: failed read is a 500, never zero; hidden calls excluded and tested.",
    "how_this_build_will_embody_it": "Tests."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-06T01:18:06Z",
    "why_it_governs": "No external config; the migration was applied and probed live.",
    "how_this_build_will_embody_it": "db:apply, probe."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-06T01:18:06Z",
    "why_it_governs": "Ground-up: schema, library, routes, screens.",
    "how_this_build_will_embody_it": "Order of the build."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-06T01:18:06Z",
    "why_it_governs": "splitMatches is the rule; the DB check mirrors it term for term, with both-ways tests and a live probe per term.",
    "how_this_build_will_embody_it": "forecastMonths.test, probe."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-12-06T01:18:06Z",
    "why_it_governs": "Each split is a new submission row; nothing is edited.",
    "how_this_build_will_embody_it": "Insert only."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-06T01:18:06Z",
    "why_it_governs": "Numbers only; 0381's no-note rule stands, erasure unchanged.",
    "how_this_build_will_embody_it": "0434 header."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-06T01:18:06Z",
    "why_it_governs": "No problem surfaced by the System.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-06T01:18:06Z",
    "why_it_governs": "Guide: the prefill suggests from deals; the person edits and decides.",
    "how_this_build_will_embody_it": "Form."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-06T01:18:06Z",
    "why_it_governs": "Honest: untimed pitches say so; times say where they're measured from; a missing time is '—', never 0.",
    "how_this_build_will_embody_it": "UI copy, averageFieldStats test."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-06T01:18:06Z",
    "why_it_governs": "Measurement: each average states how many pitches it rests on.",
    "how_this_build_will_embody_it": "firstQuestionFrom/pitchStartFrom."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-12-06T01:18:06Z",
    "why_it_governs": "Checklist: founder decision recorded (keep word times).",
    "how_this_build_will_embody_it": "Memory + trigger."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-06T01:18:06Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-06T01:18:06Z",
    "why_it_governs": "Citations require a session read.",
    "how_this_build_will_embody_it": "Every § and A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-06T01:18:06Z",
    "why_it_governs": "The opt-out and flow-use rules are code with tests that fail without them.",
    "how_this_build_will_embody_it": "Mutation checks in commands."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-06T01:18:06Z",
    "why_it_governs": "Schema-complete is not built: the column has a form that writes it and a line that shows it.",
    "how_this_build_will_embody_it": "Render test."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-06T01:18:06Z",
    "why_it_governs": "'Verified' means npm run check, named.",
    "how_this_build_will_embody_it": "Ran npm run check before commit."
  },
  {
    "id": "A35",
    "source_file": "ThinkerThinker.md",
    "line_range": "900-919",
    "read_at": "2026-12-06T01:18:06Z",
    "why_it_governs": "Named the reliance: re-reading A39 for this build changed the design (residual → fixed).",
    "how_this_build_will_embody_it": "findings (1)."
  },
  {
    "id": "A39",
    "source_file": "ThinkerThinker.md",
    "line_range": "1026-1041",
    "read_at": "2026-12-06T01:18:06Z",
    "why_it_governs": "Rep/customer comes from the recording's speakers plus the read's one rep pick; no per-line guessing.",
    "how_this_build_will_embody_it": "doorConversation returns null without a named rep (tested)."
  }
]
```
