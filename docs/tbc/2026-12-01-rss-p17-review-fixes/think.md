---
started_at: 2026-11-30T22:40:00Z
trigger: Independent review of RSS Phase 17 (25c2db99); confirmed findings fixed.
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - Phase 17 review fixes

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: dealAdoption ignores calls after a deal closed for the outcome comparison (rss_deal_signals.closed_at); adoption-board deal reads only for counted calls, in parallel batches; AdoptionBoard shows the spinner until the chosen view's rows arrive.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: fix the review's three findings.
- why-this-problem-exists: (1) the outcome used today's status and any call, so an onboarding call on a won deal counted as 'said' and inflated the win rate; (2) deal links and statuses were read one batch at a time for every call in the window; (3) switching to By deal drew the previous view's rows for a frame.
- record-consulted: the review notes; 0375 rss_deal_signals (closed_at, security invoker); remote_prospect_calls unique(session_id).
- conflicts-with-framework: NONE.
- ambiguities: NONE.

## FOUR-LAYER
1. build-structure: no new table; recipes are filters; deal adoption reuses computeAdoption's call rule.
2. operational-effect: a recipe narrows the board; By deal counts each deal once; win rates show only with enough closed deals.
3. synergetic-comp: recipes can be saved as personal views; By deal sits beside By call and By team on the same board.
4. surface: chips with a reason on hover; a table with counts beside every rate and a plain caveat.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-11-30T22:41:00Z",
    "why_it_governs": "Understand first: the review traced that the outcome used today's status against calls from any time, so post-sale calls looked like the cause of the win.",
    "how_this_build_will_embody_it": "closed_at from the database's own function."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-11-30T22:41:00Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at, after started_at."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-11-30T22:41:00Z",
    "why_it_governs": "Outside view: a manager could read 'won 75% when said' as proof; the board says it isn't.",
    "how_this_build_will_embody_it": "Plain caveat under the table."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-11-30T22:41:00Z",
    "why_it_governs": "Holistic: deal adoption must count the same calls as call adoption, or the two views disagree.",
    "how_this_build_will_embody_it": "dealAdoption uses computeAdoption's filters."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-11-30T22:41:00Z",
    "why_it_governs": "Four layers: no schema; each view behaves; recipes save as views; chips and table with counts.",
    "how_this_build_will_embody_it": "Tests."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-11-30T22:41:00Z",
    "why_it_governs": "Proactive: the reads ran for every call in the window, one batch at a time.",
    "how_this_build_will_embody_it": "Counted calls only, parallel."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-11-30T22:41:00Z",
    "why_it_governs": "External config: this phase needs no migration, environment variable or dashboard setting — it reads tables that already exist.",
    "how_this_build_will_embody_it": "Nothing to verify outside the repo."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-11-30T22:41:00Z",
    "why_it_governs": "The gap scan named these PARTIAL.",
    "how_this_build_will_embody_it": "Rows move to built."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-11-30T22:41:00Z",
    "why_it_governs": "Single source: when a deal closed is rss_deal_signals' answer (0375), consumed, not re-derived from stage events.",
    "how_this_build_will_embody_it": "RPC read."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-11-30T22:41:00Z",
    "why_it_governs": "Append-only: read only; nothing stored by this phase.",
    "how_this_build_will_embody_it": "No writes."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-11-30T22:41:00Z",
    "why_it_governs": "Erasure: this phase stores nothing new — recipes are code, and adoption is computed on read — so nothing here needs the erasure route.",
    "how_this_build_will_embody_it": "No new storage."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-11-30T22:41:00Z",
    "why_it_governs": "The Understanding Gate governs surfaced problems; this build surfaces none, so no signal threshold applies.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-11-30T22:41:00Z",
    "why_it_governs": "Guide, don't overtake: the board shows; managers decide what a message is worth.",
    "how_this_build_will_embody_it": "No recommendation."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-11-30T22:41:00Z",
    "why_it_governs": "No claim the system can't back: a win rate on fewer than five closed deals shows a dash, with the count.",
    "how_this_build_will_embody_it": "Minimum per side."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-11-30T22:41:00Z",
    "why_it_governs": "Measurement: outcome (won/lost) anchors the comparison, never whether the message was adopted alone.",
    "how_this_build_will_embody_it": "Win rate on closed deals."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-11-30T22:41:00Z",
    "why_it_governs": "Checklist: built from the founder's picker choice, written into the plan first.",
    "how_this_build_will_embody_it": "07-BUILD-ORDER and 02-FEATURE-MENU rows."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-11-30T22:41:00Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-11-30T22:41:00Z",
    "why_it_governs": "Citations require a session read.",
    "how_this_build_will_embody_it": "Every §/A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-11-30T22:41:00Z",
    "why_it_governs": "A lesson sits in a gate: the minimum is a constant the calculation and the caption share.",
    "how_this_build_will_embody_it": "One constant."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-11-30T22:41:00Z",
    "why_it_governs": "Schema-complete is not built: recipes on the board, By deal on the adoption board.",
    "how_this_build_will_embody_it": "Mounted."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-11-30T22:41:00Z",
    "why_it_governs": "Verified means the canonical command ran.",
    "how_this_build_will_embody_it": "npm run check, exit code read, before the commit."
  }
]
```
