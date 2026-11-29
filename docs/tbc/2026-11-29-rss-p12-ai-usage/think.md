---
started_at: 2026-11-29T05:05:00Z
trigger: Founder picker "AI usage meter (Recommended)" (RSS plan Phase 12; Gong F28.1).
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - AI usage meter

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: 0403 (rss_ai_usage_by_month); engineLabels.ts; /api/coach/remote/ai-usage; AiUsagePanel on Protection; tests.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: company admins see AI use by month and feature; no prices or limits.
- why-this-problem-exists: the ledger existed but only the vendor could read it.
- record-consulted: 0272 (ai_usage, ai_prices), usageLedger.ts, admin/ai-cost route, production counts (0 rows; last activity 2026-09-30).
- conflicts-with-framework: NONE.
- ambiguities: NONE.

## FOUR-LAYER
1. build-structure: one summing function; one label map with a drift test.
2. operational-effect: probe — grouped by month and feature, the from-bound holds, another company's and ELOSTATE's rows excluded.
3. synergetic-comp: sits with the other admin controls on Protection.
4. surface: a table per month with a total; plain feature names.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-11-29T05:06:00Z",
    "why_it_governs": "Understand first: every model call already writes ai_usage (0272) through llmCall's chokepoint; production has 0 rows because nothing has run since 2026-09-30 (sessions, scores and transcripts all stop then), not because recording fails.",
    "how_this_build_will_embody_it": "Clips share the transcript only; audio only for a whole, untrimmed call; trimmed lines never show."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-11-29T05:06:00Z",
    "why_it_governs": "The methodology must be in the working tree and read this session before building.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at, after started_at."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-11-29T05:06:00Z",
    "why_it_governs": "Holistic: ai_usage was vendor-only operating data; company admins now see their own company's rows as units, never ELOSTATE's own (company null) work or any price.",
    "how_this_build_will_embody_it": "The public route applies hiddenFrom, active trims and the lines loader the call page uses."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-11-29T05:06:00Z",
    "why_it_governs": "Four layers: Protection → AI usage, by month and feature, totals, a 3/6/12-month choice; nothing recorded says so.",
    "how_this_build_will_embody_it": "ShareWithCustomer on the call page; /share/[token] page."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-11-29T05:06:00Z",
    "why_it_governs": "Proactive: a test fails when the code attributes a call to an engine with no name, so the meter never shows a raw id.",
    "how_this_build_will_embody_it": "0399 checks; call_share_views has no viewer columns."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-11-29T05:06:00Z",
    "why_it_governs": "End-to-end not yet observable: the first real AI call on production is the proof (recorded in OPEN.md).",
    "how_this_build_will_embody_it": "OPEN.md founder step; SHARING_OFF_MESSAGE shown in the panel."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-11-29T05:06:00Z",
    "why_it_governs": "Single source: the ledger rows are summed in the database (rss_ai_usage_by_month); the route only folds months.",
    "how_this_build_will_embody_it": "Imported, not re-derived."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-11-29T05:06:00Z",
    "why_it_governs": "Append-only: the ledger is read, never written, here.",
    "how_this_build_will_embody_it": "Guard trigger and rules in 0399; probe proves them."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-11-29T05:06:00Z",
    "why_it_governs": "Erasure untouched: the ledger holds counts, no words.",
    "how_this_build_will_embody_it": "No customer words stored in 0399."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-11-29T05:06:00Z",
    "why_it_governs": "The Understanding Gate governs surfaced problems; a usage meter surfaces none, so no signal threshold applies — stated so the omission is a decision.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-11-29T05:06:00Z",
    "why_it_governs": "Guide, don't overtake: the meter shows counts; it sets no limit and blocks nothing.",
    "how_this_build_will_embody_it": "A link is made only on the rep's click and copied by them."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-11-29T05:06:00Z",
    "why_it_governs": "No claim it can't back: counts only; no price, credit or estimate is invented.",
    "how_this_build_will_embody_it": "Units only; pricing stays the founder's (F28.2–F28.6 open)."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-11-29T05:06:00Z",
    "why_it_governs": "Measurement: units the providers report, not estimates; unmetered calls are logged as unmetered, never zero.",
    "how_this_build_will_embody_it": "The panel shows views and last open only."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-11-29T05:06:00Z",
    "why_it_governs": "Checklist: decision made by the founder picker (AI usage meter).",
    "how_this_build_will_embody_it": "No picker; built from the plan row (Phase 10)."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-11-29T05:06:00Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-11-29T05:06:00Z",
    "why_it_governs": "Citations require a session read.",
    "how_this_build_will_embody_it": "Every §/A cited here is in this manifest with an in-session read_at."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-11-29T05:06:00Z",
    "why_it_governs": "A lesson must sit in a gate: the route-gate and tenant-pin audits run over the new routes.",
    "how_this_build_will_embody_it": "npm run check includes invariant-audit and rls-audit."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-11-29T05:06:00Z",
    "why_it_governs": "Schema-complete is not built: the meter is on Protection.",
    "how_this_build_will_embody_it": "ShareWithCustomer on the call page."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-11-29T05:06:00Z",
    "why_it_governs": "Verified means the canonical command ran.",
    "how_this_build_will_embody_it": "npm run check, exit code read, before the commit."
  }
]
```
