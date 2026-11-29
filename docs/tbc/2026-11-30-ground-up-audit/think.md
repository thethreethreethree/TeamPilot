---
started_at: 2026-11-29T19:39:00Z
trigger: Founder picker "Audit and harden (Recommended)" — §1.7 ground-up audit of the 2026-11-27 → 11-30 batches.
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - Ground-up audit and hardening

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: the audit record; verify:live derived append-only check and share guard; 0406 (rss_score_visible_at, hidden-by-setting count); Coach Assessment route and board; drift tests.
- canonical-gate: `npm run check` + `npm run verify:live`

## UNDERSTANDING
- request-restated: audit what was built, fix what turns up, close what doesn't need the founder.
- why-this-problem-exists: each batch was reviewed alone; shared layers (live registry, config) weren't.
- record-consulted: verify-invariants-live.mjs, docs/AUTH-REDIRECTS.md, production responses, OPEN.md items of this session.
- conflicts-with-framework: NONE.
- ambiguities: NONE.

## FOUR-LAYER
1. build-structure: the live registry derived from migrations; the decision given its level.
2. operational-effect: 212 rules checked live; the board says what's hidden.
3. synergetic-comp: the policies' meaning unchanged (probe 8/8).
4. surface: one amber line on the board.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-11-29T19:40:00Z",
    "why_it_governs": "Understand first: a ground-up audit (founder picker 'Audit and harden') of this session's batches, looking for what per-batch reviews couldn't see — the layers they share (live config, the live append-only registry, single-source decisions).",
    "how_this_build_will_embody_it": "Clips share the transcript only; audio only for a whole, untrimmed call; trimmed lines never show."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-11-29T19:40:00Z",
    "why_it_governs": "The methodology must be in the working tree and read this session before building.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at, after started_at."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-11-29T19:40:00Z",
    "why_it_governs": "Holistic: a hidden score read as 'not scored' would have let the re-score path replace it unarchived, and the panel offer a scoring run — both closed.",
    "how_this_build_will_embody_it": "The public route applies hiddenFrom, active trims and the lines loader the call page uses."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-11-29T19:40:00Z",
    "why_it_governs": "Four layers: an admin picks per scorecard on Settings (Sales Coach) and Protection (Remote Sales); a restricted result carries a badge; a hidden one says it's scored and who sees it.",
    "how_this_build_will_embody_it": "ShareWithCustomer on the call page; /share/[token] page."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-11-29T19:40:00Z",
    "why_it_governs": "Proactive: the manager leaderboard read the whole company regardless of the reporting tree — fixed by the same visibility filter.",
    "how_this_build_will_embody_it": "0399 checks; call_share_views has no viewer columns."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-11-29T19:40:00Z",
    "why_it_governs": "No outside setting: the default is today's rule, so nothing changes until an admin chooses.",
    "how_this_build_will_embody_it": "OPEN.md founder step; SHARING_OFF_MESSAGE shown in the panel."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-11-29T19:40:00Z",
    "why_it_governs": "Single source: 'hidden by the setting' is computed from the one decision given the level (rss_score_visible_at), not a copy of it.",
    "how_this_build_will_embody_it": "Imported, not re-derived."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-11-29T19:40:00Z",
    "why_it_governs": "Append-only: a change is a new settings row; the latest is in force.",
    "how_this_build_will_embody_it": "Guard trigger and rules in 0399; probe proves them."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-11-29T19:40:00Z",
    "why_it_governs": "Erasure untouched: the setting holds no customer words.",
    "how_this_build_will_embody_it": "No customer words stored in 0399."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-11-29T19:40:00Z",
    "why_it_governs": "The Understanding Gate governs surfaced problems; a score visibility setting surfaces none, so no signal threshold applies — stated so the omission is a decision.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-11-29T19:40:00Z",
    "why_it_governs": "Guide, don't overtake: the admin decides; the default keeps today's behaviour.",
    "how_this_build_will_embody_it": "A link is made only on the rep's click and copied by them."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-11-29T19:40:00Z",
    "why_it_governs": "No claim the system can't back: a hidden score is said to exist, never shown.",
    "how_this_build_will_embody_it": "The hidden-score message names who sees it; no number leaves."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-11-29T19:40:00Z",
    "why_it_governs": "Measurement: totals on a rep's board rest only on scores the rep may see.",
    "how_this_build_will_embody_it": "The panel shows views and last open only."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-11-29T19:40:00Z",
    "why_it_governs": "Checklist: decision made by the founder picker (Score visibility).",
    "how_this_build_will_embody_it": "No picker; built from the plan row (Phase 10)."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-11-29T19:40:00Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-11-29T19:40:00Z",
    "why_it_governs": "Citations require a session read.",
    "how_this_build_will_embody_it": "Every §/A cited here is in this manifest with an in-session read_at."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-11-29T19:40:00Z",
    "why_it_governs": "A lesson must sit in a gate: the route-gate and tenant-pin audits run over the new routes.",
    "how_this_build_will_embody_it": "npm run check includes invariant-audit and rls-audit."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-11-29T19:40:00Z",
    "why_it_governs": "Schema-complete is not built: the setting is on two screens and the badge on the score panel.",
    "how_this_build_will_embody_it": "ShareWithCustomer on the call page."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-11-29T19:40:00Z",
    "why_it_governs": "Verified means the canonical command ran.",
    "how_this_build_will_embody_it": "npm run check, exit code read, before the commit."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-11-29T19:40:00Z",
    "why_it_governs": "Ground-up audit: foundation up, outside view, honest flags on the record, flags not blockers.",
    "how_this_build_will_embody_it": "docs/audits/2026-11-30-ground-up-audit-rss-revenue-batches.md, layer by layer, with its flag table."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "58-62",
    "read_at": "2026-11-29T19:40:00Z",
    "why_it_governs": "Outside view: the audit reads this session's batches as if someone else built them — no investment in defending the choices made hours earlier.",
    "how_this_build_will_embody_it": "Each layer's flags stated, including the founder-owned ones."
  }
]
```
