---
started_at: 2026-11-30T04:05:00Z
trigger: Independent review of RSS Phase 15 (15a-15d) + founder picker "Managers keep seeing it" (private calls).
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - Phase 15 review fixes; private calls stay visible to managers

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: 0419 (rss_call_hidden_for: privacy exempts the managers over the rep; marks readable by them); skipped-calls score existence via the service role for visible calls; share notices refresh; a sharer takes back their own share without reopening the call; hidden route reports private calls; HiddenCallNotice; PrivateCallToggle wording; auto-close cron records NO_AUDIO; plan and feature menu.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: fix what the Phase 15 review confirmed, and apply the founder's ruling on private calls.
- why-this-problem-exists: (1) score visibility hid scores from the manager's own read, so retried-and-scored calls read as failed; (2) the bell's per-call dedupe dropped every share after the first; (3) DELETE re-opened the call through the sharer, so one who lost access couldn't revoke; (4) the hidden route returned 'visible' for a private call with no phrase hide; (5) 0418 let a rep hide a call from their own manager — the founder ruled managers keep seeing it; (6) NO_AUDIO had no writer, so the report never showed calls that ended without audio.
- record-consulted: the review notes, 0242 dedupe index and notify.ts refresh form, 0273/0298 tree functions (rss_can_view_rep, rss_tree_active, rss_is_manager), 0401/0402 score visibility, auto-close cron, failures.ts.
- conflicts-with-framework: NONE.
- ambiguities: Phrase hides keep their audience (rep and admins); only privacy gains the managers. The phrase-hide branch wasn't re-staged live (no phrase in the staged company); its SQL is unchanged from 0418, where it was probed.

## FOUR-LAYER
1. build-structure: one verdict, two reasons, two audiences.
2. operational-effect: each finding's scenario now behaves; tested.
3. synergetic-comp: managers' coaching and numbers include private calls; colleagues and shares don't.
4. surface: messages name the real reason a call is hidden.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-11-30T04:06:00Z",
    "why_it_governs": "Understand first: each finding came with its failure scenario from the review; the private-call audience is the founder's ruling, recorded from the picker.",
    "how_this_build_will_embody_it": "Fix per scenario; 0419 per ruling."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-11-30T04:06:00Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at, after started_at."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-11-30T04:06:00Z",
    "why_it_governs": "Outside view: the review read Phase 15 as someone else's code.",
    "how_this_build_will_embody_it": "All confirmed findings fixed."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-11-30T04:06:00Z",
    "why_it_governs": "Holistic: the private exemption lives in the one verdict, so every policy and reader follows; phrase hides keep their audience.",
    "how_this_build_will_embody_it": "rss_call_hidden_for only."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-11-30T04:06:00Z",
    "why_it_governs": "Four layers: verdict; behaviour per scenario; managers' coaching keeps private calls; messages name the reason.",
    "how_this_build_will_embody_it": "Tests + probe."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-11-30T04:06:00Z",
    "why_it_governs": "Proactive: NO_AUDIO had no writer, so the new report could never show calls that ended without audio.",
    "how_this_build_will_embody_it": "Auto-close cron writes it."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-11-30T04:06:00Z",
    "why_it_governs": "External config: only migration 0419, applied and probed live before the commit.",
    "how_this_build_will_embody_it": "db:apply + probe."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-11-30T04:06:00Z",
    "why_it_governs": "The review is a layer of audit over Phase 15.",
    "how_this_build_will_embody_it": "Findings recorded."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-11-30T04:06:00Z",
    "why_it_governs": "Single source: privacy is decided in rss_call_hidden_for; the hidden route asks it instead of reading call_hides alone.",
    "how_this_build_will_embody_it": "hiddenFrom every time."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-11-30T04:06:00Z",
    "why_it_governs": "Append-only: marks, grants, revocations and failures are rows; nothing edited except a notice refresh, which the bell table allows by design (read state).",
    "how_this_build_will_embody_it": "As before."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-11-30T04:06:00Z",
    "why_it_governs": "Erasure: no new text is stored.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-11-30T04:06:00Z",
    "why_it_governs": "The Understanding Gate governs surfaced problems; this build surfaces none, so no signal threshold applies.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-11-30T04:06:00Z",
    "why_it_governs": "Guide, don't overtake: the founder decided who sees a private call; built as chosen.",
    "how_this_build_will_embody_it": "Picker answer."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-11-30T04:06:00Z",
    "why_it_governs": "No claim the system can't back: a private call is no longer reported as visible; a retried call no longer reported as failed.",
    "how_this_build_will_embody_it": "Fixes 1 and 4."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-11-30T04:06:00Z",
    "why_it_governs": "Measurement: managers keep private calls in coaching and team numbers, so they can't be gamed.",
    "how_this_build_will_embody_it": "0419."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-11-30T04:06:00Z",
    "why_it_governs": "Checklist: built from the founder's picker choice, written into the plan first.",
    "how_this_build_will_embody_it": "07-BUILD-ORDER and 02-FEATURE-MENU rows."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-11-30T04:06:00Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-11-30T04:06:00Z",
    "why_it_governs": "Citations require a session read.",
    "how_this_build_will_embody_it": "Every §/A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-11-30T04:06:00Z",
    "why_it_governs": "A lesson sits in a gate: the audience rule is in SQL and probed live.",
    "how_this_build_will_embody_it": "Probe."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-11-30T04:06:00Z",
    "why_it_governs": "Schema-complete is not built: the notice tells a viewer why a call is closed to them.",
    "how_this_build_will_embody_it": "HiddenCallNotice."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-11-30T04:06:00Z",
    "why_it_governs": "Verified means the canonical command ran.",
    "how_this_build_will_embody_it": "npm run check, exit code read, before the commit."
  }
]
```
