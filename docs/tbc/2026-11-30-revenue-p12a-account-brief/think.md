---
started_at: 2026-11-29T23:52:00Z
trigger: Founder picker "Account depth (Recommended)" (revenue plan Phase 12a; Gong F13.4, F21.2).
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - Account brief and timeline filters

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: 0409 (account_briefs; three erasure functions); accountBrief.ts, accountBriefRun.ts, accountBriefCoach; /api/coach/remote/accounts/[aid]/brief; DealBrief.tsx shared panel; RemoteAccount timeline filters and brief; tests.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: a stored, cited account brief and a filterable account timeline.
- why-this-problem-exists: account reads were live-only (Ask) and the timeline had no filters.
- record-consulted: 0374 (deal briefs and erasure), 0377 (latest erasure bodies), dealBrief.ts, dealBriefRun.ts, dealCalls.ts, accounts.ts, RemoteAccount.tsx.
- conflicts-with-framework: NONE.
- ambiguities: NONE.

## FOUR-LAYER
1. build-structure: the deal brief's parser and panel, reused; one write path.
2. operational-effect: a brief from the newest 8 calls across the account's deals, each point cited; stale on change.
3. synergetic-comp: erased with its calls, deals or account; hidden calls hide it.
4. surface: the brief above Ask; Calls / Deal changes / To-dos chips and a deal picker on the timeline.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-11-29T23:53:00Z",
    "why_it_governs": "Understand first: the account page had one unfiltered timeline and no brief; the gap scan marked F13.4 and F21.2 partial. A brief quotes the customer, so before building it the erasure path had to reach it (deal briefs: 0374's pattern).",
    "how_this_build_will_embody_it": "Clips share the transcript only; audio only for a whole, untrimmed call; trimmed lines never show."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-11-29T23:53:00Z",
    "why_it_governs": "The methodology must be in the working tree and read this session before building.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at, after started_at."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-11-29T23:53:00Z",
    "why_it_governs": "Holistic: a hidden score read as 'not scored' would have let the re-score path replace it unarchived, and the panel offer a scoring run — both closed.",
    "how_this_build_will_embody_it": "The public route applies hiddenFrom, active trims and the lines loader the call page uses."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-11-29T23:53:00Z",
    "why_it_governs": "Four layers: an admin picks per scorecard on Settings (Sales Coach) and Protection (Remote Sales); a restricted result carries a badge; a hidden one says it's scored and who sees it.",
    "how_this_build_will_embody_it": "ShareWithCustomer on the call page; /share/[token] page."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-11-29T23:53:00Z",
    "why_it_governs": "Proactive: the manager leaderboard read the whole company regardless of the reporting tree — fixed by the same visibility filter.",
    "how_this_build_will_embody_it": "0399 checks; call_share_views has no viewer columns."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-11-29T23:53:00Z",
    "why_it_governs": "No outside setting; the retention purge fails closed when the library can't be read.",
    "how_this_build_will_embody_it": "OPEN.md founder step; SHARING_OFF_MESSAGE shown in the panel."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-11-29T23:53:00Z",
    "why_it_governs": "Single source: the account brief reuses the deal brief's parser and storage pattern (one rule: a point with no cited line is dropped), and the account's calls come through accountDetail and loadCallsByIds, the reads the page and the MCP account ask already use.",
    "how_this_build_will_embody_it": "Imported, not re-derived."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-11-29T23:53:00Z",
    "why_it_governs": "Append-only: warning limits are a new row per change (0407).",
    "how_this_build_will_embody_it": "Guard trigger and rules in 0399; probe proves them."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-11-29T23:53:00Z",
    "why_it_governs": "Erasure: an account brief is deleted with any call it read (rss_erase_sessions), an erased deal's calls (rss_erase_prospects) and an erased account (rss_erase_contacts) — each 0377's body plus one step; probed on production. Free-text account notes left out: erasure can't reach free text (the F22.3 rule).",
    "how_this_build_will_embody_it": "No customer words stored in 0399."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-11-29T23:53:00Z",
    "why_it_governs": "The Understanding Gate governs surfaced problems; a score visibility setting surfaces none, so no signal threshold applies — stated so the omission is a decision.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-11-29T23:53:00Z",
    "why_it_governs": "Guide, don't overtake: the admin decides; the default keeps today's behaviour.",
    "how_this_build_will_embody_it": "A link is made only on the rep's click and copied by them."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-11-29T23:53:00Z",
    "why_it_governs": "No claim the system can't back: a hidden score is said to exist, never shown.",
    "how_this_build_will_embody_it": "The hidden-score message names who sees it; no number leaves."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-11-29T23:53:00Z",
    "why_it_governs": "Measurement: totals on a rep's board rest only on scores the rep may see.",
    "how_this_build_will_embody_it": "The panel shows views and last open only."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-11-29T23:53:00Z",
    "why_it_governs": "Checklist: decision made by the founder picker (Account depth).",
    "how_this_build_will_embody_it": "No picker; built from the plan row (Phase 10)."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-11-29T23:53:00Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-11-29T23:53:00Z",
    "why_it_governs": "Citations require a session read.",
    "how_this_build_will_embody_it": "Every §/A cited here is in this manifest with an in-session read_at."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-11-29T23:53:00Z",
    "why_it_governs": "A lesson must sit in a gate: the route-gate and tenant-pin audits run over the new routes.",
    "how_this_build_will_embody_it": "npm run check includes invariant-audit and rls-audit."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-11-29T23:53:00Z",
    "why_it_governs": "Schema-complete is not built: the setting is on two screens and the badge on the score panel.",
    "how_this_build_will_embody_it": "ShareWithCustomer on the call page."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-11-29T23:53:00Z",
    "why_it_governs": "Verified means the canonical command ran.",
    "how_this_build_will_embody_it": "npm run check, exit code read, before the commit."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-11-29T23:53:00Z",
    "why_it_governs": "Ground-up: the scan is the record-vs-code layer of the audit; its fixes close what it found.",
    "how_this_build_will_embody_it": "docs/audits/2026-11-30-ground-up-audit-rss-revenue-batches.md, layer by layer, with its flag table."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "58-62",
    "read_at": "2026-11-29T23:53:00Z",
    "why_it_governs": "Outside view: the audit reads this session's batches as if someone else built them — no investment in defending the choices made hours earlier.",
    "how_this_build_will_embody_it": "Each layer's flags stated, including the founder-owned ones."
  }
]
```
