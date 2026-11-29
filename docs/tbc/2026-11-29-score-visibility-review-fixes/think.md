---
started_at: 2026-11-29T00:30:00Z
trigger: Independent review of 6e04836f (score visibility).
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - Score visibility review fixes

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: 0402 (channel scorecard, service-role-only guard, rep's-company tree, patterns, never-null); scoreSession existence read; first-score response; companyVisibility per scorecard; leaderboard by module; GET visibility; comment/share checks; Ask wording; panel text.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: fix what the review confirmed.
- why-this-problem-exists: 0401 fixed the overwrite hole at one caller of scoreSession, not in scoreSession; it trusted a null uid; it named scorecards from the rubric version.
- record-consulted: the review report; scoreSession.ts and its callers; 0298 (null-uid lesson); 0301 (channel rule); 0258/0273 (patterns).
- conflicts-with-framework: NONE.
- ambiguities: NONE.

## FOUR-LAYER
1. build-structure: one decision function, two namers.
2. operational-effect: probe — default unchanged for 8 of 8; the other card's setting leaves this call alone; anon false.
3. synergetic-comp: patterns, recordings comments and shares, Ask follow the setting.
4. surface: the setting says a call's scorecard is its channel and what else follows.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-11-29T00:31:00Z",
    "why_it_governs": "Understand first: the review of 6e04836f found the unarchived-overwrite hole closed in one route but open in three (scoreSession's skip read through the rep's client), a first score's numbers returned to someone it's hidden from, a null-uid trust that let the anon key ask about anyone, and the scorecard named by rubric version rather than channel.",
    "how_this_build_will_embody_it": "Clips share the transcript only; audio only for a whole, untrimmed call; trimmed lines never show."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-11-29T00:31:00Z",
    "why_it_governs": "The methodology must be in the working tree and read this session before building.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at, after started_at."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-11-29T00:31:00Z",
    "why_it_governs": "Holistic: patterns (built from the grades), recordings comments and shares, and Ask's wording all sit downstream of a score and now follow its setting.",
    "how_this_build_will_embody_it": "The public route applies hiddenFrom, active trims and the lines loader the call page uses."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-11-29T00:31:00Z",
    "why_it_governs": "Four layers: an admin picks per scorecard on Settings (Sales Coach) and Protection (Remote Sales); a restricted result carries a badge; a hidden one says it's scored and who sees it.",
    "how_this_build_will_embody_it": "ShareWithCustomer on the call page; /share/[token] page."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-11-29T00:31:00Z",
    "why_it_governs": "Proactive: the probe found an anon answer of null vs false that told which terms held — now coalesced to false.",
    "how_this_build_will_embody_it": "0399 checks; call_share_views has no viewer columns."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-11-29T00:31:00Z",
    "why_it_governs": "No outside setting: the default is today's rule, so nothing changes until an admin chooses.",
    "how_this_build_will_embody_it": "OPEN.md founder step; SHARING_OFF_MESSAGE shown in the panel."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-11-29T00:31:00Z",
    "why_it_governs": "Single source: rss_score_visible_on is the one decision; rss_pitch_visible (channel) and rss_pattern_visible (version) only name the scorecard; TS mirrors pinned by drift tests on both branches.",
    "how_this_build_will_embody_it": "Imported, not re-derived."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-11-29T00:31:00Z",
    "why_it_governs": "Append-only: a change is a new settings row; the latest is in force.",
    "how_this_build_will_embody_it": "Guard trigger and rules in 0399; probe proves them."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-11-29T00:31:00Z",
    "why_it_governs": "Erasure untouched: the setting holds no customer words.",
    "how_this_build_will_embody_it": "No customer words stored in 0399."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-11-29T00:31:00Z",
    "why_it_governs": "The Understanding Gate governs surfaced problems; a score visibility setting surfaces none, so no signal threshold applies — stated so the omission is a decision.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-11-29T00:31:00Z",
    "why_it_governs": "Guide, don't overtake: the admin decides; the default keeps today's behaviour.",
    "how_this_build_will_embody_it": "A link is made only on the rep's click and copied by them."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-11-29T00:31:00Z",
    "why_it_governs": "No claim the system can't back: a hidden score is said to exist, never shown.",
    "how_this_build_will_embody_it": "The hidden-score message names who sees it; no number leaves."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-11-29T00:31:00Z",
    "why_it_governs": "Measurement: totals on a rep's board rest only on scores the rep may see.",
    "how_this_build_will_embody_it": "The panel shows views and last open only."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-11-29T00:31:00Z",
    "why_it_governs": "Checklist: decision made by the founder picker (Score visibility).",
    "how_this_build_will_embody_it": "No picker; built from the plan row (Phase 10)."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-11-29T00:31:00Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-11-29T00:31:00Z",
    "why_it_governs": "Citations require a session read.",
    "how_this_build_will_embody_it": "Every §/A cited here is in this manifest with an in-session read_at."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-11-29T00:31:00Z",
    "why_it_governs": "A lesson must sit in a gate: the route-gate and tenant-pin audits run over the new routes.",
    "how_this_build_will_embody_it": "npm run check includes invariant-audit and rls-audit."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-11-29T00:31:00Z",
    "why_it_governs": "Schema-complete is not built: the setting is on two screens and the badge on the score panel.",
    "how_this_build_will_embody_it": "ShareWithCustomer on the call page."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-11-29T00:31:00Z",
    "why_it_governs": "Verified means the canonical command ran.",
    "how_this_build_will_embody_it": "npm run check, exit code read, before the commit."
  }
]
```
