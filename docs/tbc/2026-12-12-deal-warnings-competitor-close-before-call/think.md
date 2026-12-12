---
started_at: 2026-12-12T06:58:36Z
trigger: Founder 2026-12-12 picker "Deals & forecast (Recommended)"; second item of the batch.
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - Gong gap C-DEAL-21 and F20.5: competitor-mentioned and close-before-next-call deal warnings

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: 0461 widens deal_warning_snapshots.reasons and adds rss_deal_signals.competitors (latest intel per call); dealRisk gains competitor_mentioned (named within 30 days) and close_before_next_call; listProspects maps competitors; the panel's Warnings tab names them; a sql-harness claim.
- canonical-gate: `npm run check` (with local Postgres 16 on 5433 so migration:audit and sql:harness run)

## UNDERSTANDING
- request-restated: Founder 2026-12-12 picker: Deals & forecast first.
- why-this-problem-exists: [OBSERVED] GAP-STATUS.md C-DEAL-21 PARTIAL: "Not a deal warning; competitor mentions show in Market (manager) and a tracker_heard agent can notify, but nothing flags the deal on the board". Gong F20.5 lists close date before the next meeting; dealRisk had no such reason.
- record-consulted: [OBSERVED] marketRead.ts reads competitors from events kind coach.session_intel_generated per sales_session subject; 0348 makes call events follow call access; 0382 checks reasons against a fixed list.
- conflicts-with-framework: NONE.
- ambiguities: [INFERRED] 30 days is a fixed default, not yet a company setting; champion left, missing contract and no reply after proposal need facts not captured today and are left for their own build.

## FOUR-LAYER
1. build-structure: facts in SQL, the rule in dealRisk (tested), one migration.
2. operational-effect: a deal with a competitor named lately, or a close date before its next call, is flagged.
3. composition: board pill, panel Warnings tab, nightly snapshot and Ask all read dealRisk.
4. UI: one more line in the Warnings tab naming the competitors.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-12T06:58:39Z",
    "why_it_governs": "The gap was diagnosed from the 577-item Gong catalogue checked against code before any line was written.",
    "how_this_build_will_embody_it": "think."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-12T06:58:39Z",
    "why_it_governs": "CLAUDE.md and ThinkerThinker.md are in the tree and were opened this session; hashes match HEAD.",
    "how_this_build_will_embody_it": "front matter."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-12T06:58:39Z",
    "why_it_governs": "Outside view: a Gong buyer expects a deal to flag a competitor named on its calls.",
    "how_this_build_will_embody_it": "why."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-12T06:58:39Z",
    "why_it_governs": "Holistic: a new reason reaches the nightly snapshot table, whose check would refuse it; the migration widens it first.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-12T06:58:39Z",
    "why_it_governs": "Workflow: the warning shows on the board risk pill and the panel Warnings tab with the competitors named and what to do.",
    "how_this_build_will_embody_it": "layers."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-12T06:58:39Z",
    "why_it_governs": "Searched adjacent: every reason list (snapshot check, words, fixes) was found by grep and updated together.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-12T06:58:39Z",
    "why_it_governs": "No external config: migration applied via db:verify then db:apply; live grants and constraint probed.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-12T06:58:39Z",
    "why_it_governs": "The gap status is the ground-up audit of the revenue stack against Gong, by area.",
    "how_this_build_will_embody_it": "record."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-12T06:58:39Z",
    "why_it_governs": "dealRisk stays the one verdict; the database returns facts only and the board, panel and nightly job consume it.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "339-346",
    "read_at": "2026-12-12T06:58:39Z",
    "why_it_governs": "Competitors come from each call's latest append-only intel event; nothing is stored or updated.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-12T06:58:39Z",
    "why_it_governs": "Erasure unaffected: competitor names are company names already on Market; no customer words are stored.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-12T06:58:39Z",
    "why_it_governs": "Understanding gate unaffected, verdict: no problem surfacing changes in this build.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-12T06:58:39Z",
    "why_it_governs": "Guide-don't-overtake unaffected: no AI behaviour is added; numbers are shown, not acted on.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-12T06:58:39Z",
    "why_it_governs": "An unread fact raises nothing: competitors absent before 0461 mean not read, never none named.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-12T06:58:39Z",
    "why_it_governs": "Measurement unaffected: warnings are facts a rep can check, not scores.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "450-500",
    "read_at": "2026-12-12T06:58:39Z",
    "why_it_governs": "Checklist run; the founder chose Deals & forecast first through a picker (AMD-013).",
    "how_this_build_will_embody_it": "request."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-12T06:58:39Z",
    "why_it_governs": "Methodology in the working tree governs this build, opened from the tree this session.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-12T06:58:39Z",
    "why_it_governs": "Every section cited in this record and the commit has a session read in this manifest.",
    "how_this_build_will_embody_it": "manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-12T06:58:39Z",
    "why_it_governs": "A sql-harness claim fails without 0461 (column competitors does not exist) and passes with it.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-12T06:58:39Z",
    "why_it_governs": "Reachable: intel events are written for every scored sales call; the warning reads them through the list.",
    "how_this_build_will_embody_it": "layers."
  },
  {
    "id": "A35",
    "source_file": "ThinkerThinker.md",
    "line_range": "900-919",
    "read_at": "2026-12-12T06:58:39Z",
    "why_it_governs": "Named the reliance: the warning trusts the intel extraction to name competitors; a missed name raises nothing.",
    "how_this_build_will_embody_it": "ambiguities."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-12T06:58:39Z",
    "why_it_governs": "'Verified' means npm run check with its exit code, not the scoped vitest runs.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A39",
    "source_file": "ThinkerThinker.md",
    "line_range": "1026-1041",
    "read_at": "2026-12-12T06:58:39Z",
    "why_it_governs": "AI surface unaffected: Ask pipeline receives the same rows plus a category word.",
    "how_this_build_will_embody_it": "scope."
  }
]
```
