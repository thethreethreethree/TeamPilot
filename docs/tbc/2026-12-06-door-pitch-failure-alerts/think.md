---
started_at: 2026-12-05T20:40:47Z
trigger: Founder 2026-12-06: 'Our client/partner is asking why the system is unreliable'; founder picker 'Reliability alerts first (Recommended)'.
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - Door pitch failure alerts — a failed pitch tells the rep and their managers the same day

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: 0429 (door_pitch_failed type, once-per-pitch index); notifyDoorPitchFailed; setPitchStatus hook; NotificationBell text and link; tests.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: make door-app failures visible the same day, without waiting on Sentry/email.
- why-this-problem-exists: 22 of 148 door pitches failed (Aug–Sep) and 18 iPhone pitches were lost (Nov) with nobody told; production has no Sentry or email, and the bell had no failure alert.
- record-consulted: Probes 2026-12-06 (OBSERVED): pitches failed 14 Aug (7 STT 400, 4 company setup, 3 no audio), 8 Sep (no speech); none since 2026-09-23. manager_notifications types (0391) had no failure type; setPitchStatus is the single writer of pitches.status (worker failure paths at worker.ts:102,126,139,150,166,208,236,335).
- conflicts-with-framework: NONE.
- ambiguities: Recipients: the rep plus resolveManagers (the rule every manager alert uses) [INFERRED right]. Old failures are not back-filled as alerts (they would be weeks stale) [ASSUMED].

## FOUR-LAYER
1. build-structure: one alert type, one sender, hooked at the single status writer.
2. operational-effect: a failed pitch creates a bell alert for rep and managers, once each.
3. synergetic-comp: same bell, mute rules and recipients as other alerts; status write still throws on error and alerts only after it lands.
4. surface: plain sentence with the curated reason; opens the pitch's report card.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-05T20:45:47Z",
    "why_it_governs": "Understand first: measured every failure by month and cause before building.",
    "how_this_build_will_embody_it": "Probes p25c/p25d."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-05T20:45:47Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at, after started_at."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-05T20:45:47Z",
    "why_it_governs": "Outside view: the client sees silence, not errors.",
    "how_this_build_will_embody_it": "Alert to rep and managers."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-05T20:45:47Z",
    "why_it_governs": "Holistic: hooked at the single status writer; recipients and mute rules shared with every alert.",
    "how_this_build_will_embody_it": "setPitchStatus."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-05T20:45:47Z",
    "why_it_governs": "Four layers checked; the alert is reachable on the phone bell.",
    "how_this_build_will_embody_it": "SalesCoachShell mobile bell."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-05T20:45:47Z",
    "why_it_governs": "Proactive: found that lost-on-phone recordings still raise nothing; flagged R1.",
    "how_this_build_will_embody_it": "Residual."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-05T20:45:47Z",
    "why_it_governs": "External config: Sentry/email missing is the root of silence; this path needs none, and the gap is flagged to the founder.",
    "how_this_build_will_embody_it": "R2."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-05T20:45:47Z",
    "why_it_governs": "Ground-up: schema, library, routes, screens.",
    "how_this_build_will_embody_it": "Order of the build."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-05T20:45:47Z",
    "why_it_governs": "Single source: the alert fires from the one function that writes 'failed'; the reason is pitchFailureMessage's.",
    "how_this_build_will_embody_it": "notify.ts."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-12-05T20:45:47Z",
    "why_it_governs": "Append-only: alerts are inserted, never edited.",
    "how_this_build_will_embody_it": "insert only."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-05T20:45:47Z",
    "why_it_governs": "Erasure: the alert carries no customer words or household name.",
    "how_this_build_will_embody_it": "payload."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-05T20:45:47Z",
    "why_it_governs": "No problem surfaced by the System.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-05T20:45:47Z",
    "why_it_governs": "Guide: states what happened and opens the pitch; no blame on the rep.",
    "how_this_build_will_embody_it": "Curated text."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-05T20:45:47Z",
    "why_it_governs": "Honest: the reason is the curated one; raw errors never shown.",
    "how_this_build_will_embody_it": "pitchFailureMessage."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-05T20:45:47Z",
    "why_it_governs": "Measurement: failure counts from the record, by cause.",
    "how_this_build_will_embody_it": "Findings artifact."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-12-05T20:45:47Z",
    "why_it_governs": "Checklist: picker recorded.",
    "how_this_build_will_embody_it": "Picker."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-05T20:45:47Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-05T20:45:47Z",
    "why_it_governs": "Citations require a session read.",
    "how_this_build_will_embody_it": "Every § and A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-05T20:45:47Z",
    "why_it_governs": "Gate: the alert is wired at the writer and tested both ways (failed alerts; others don't).",
    "how_this_build_will_embody_it": "writeHonesty test."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-05T20:45:47Z",
    "why_it_governs": "Write path and read path both built: sender, bell text, link.",
    "how_this_build_will_embody_it": "Tests."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-05T20:45:47Z",
    "why_it_governs": "Verified means the canonical command ran.",
    "how_this_build_will_embody_it": "npm run check, exit code read, before the commit."
  }
]
```
