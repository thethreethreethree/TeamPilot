---
started_at: 2026-12-06T00:11:40Z
trigger: Gap recheck 2026-12-03 (docs/audits/2026-12-03-gap-recheck.md:108): F31.3 Settings/library/coaching APIs STILL OPEN (library and todos since built in E16; coaching not).
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - Coaching API - per-manager coaching counts over 7/30/90 days, by the inbox's own rule

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: publicApiRead.ts 'coaching' resource; /api/v1/coaching route; apiReference entry; ApiKeysPanel resource list; publicApiCoaching.test.ts; Engage build order E22.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: Build toward Gong parity (founder goal); F31.3's coaching part needs no external config or decision.
- why-this-problem-exists: A company syncing to a BI tool could read calls, scores and stats but not whether managers were coaching - the numbers only lived on the inbox screen.
- record-consulted: coaching-metrics computes per-manager totals with feedbackTotals over events from loadCoachingEvents (D8 countsAsFeedback), on phone/video calls from up to 180 days before the period, hidden calls excluded. The public API reads the whole company with OUTSIDE_READER.
- conflicts-with-framework: NONE.
- ambiguities: Company-wide (an API key reads the whole company), unlike the inbox's tree. No listen counts or response hours in this first cut [INFERRED: keep to the shared feedbackTotals verdict]. Methodology read at read_at.

## FOUR-LAYER
1. build-structure: one more resource in readResource with the same gate, pin, usage log; the counts are feedbackTotals itself.
2. operational-effect: per manager: feedback given, calls with feedback, calls with comments sent, score changes, in person; 400 on bad days; 500 on a failed read, never zeros.
3. composition: the reference's drift test forced the new endpoint into the reference (it failed until listed).
4. UI: listed in Settings -> API keys and the reference table.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-06T00:13:20Z",
    "why_it_governs": "Understand first: read how the inbox counts feedback before exposing it.",
    "how_this_build_will_embody_it": "Record."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-06T00:13:20Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at, after started_at."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-06T00:13:20Z",
    "why_it_governs": "Outside view: a revenue-ops analyst wants coaching activity next to call stats in their BI tool.",
    "how_this_build_will_embody_it": "Endpoint."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-06T00:13:20Z",
    "why_it_governs": "Holistic: other resources unchanged (publicApi.test 23/23).",
    "how_this_build_will_embody_it": "Suites."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-06T00:13:20Z",
    "why_it_governs": "Four layers checked; listed where keys are made.",
    "how_this_build_will_embody_it": "Panel."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-06T00:13:20Z",
    "why_it_governs": "Proactive: failed read is a 500, never zero; hidden calls excluded and tested.",
    "how_this_build_will_embody_it": "Tests."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-06T00:13:20Z",
    "why_it_governs": "No external config involved.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-06T00:13:20Z",
    "why_it_governs": "Ground-up: schema, library, routes, screens.",
    "how_this_build_will_embody_it": "Order of the build."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-06T00:13:20Z",
    "why_it_governs": "Consume the verdict: feedbackTotals is called, not re-derived.",
    "how_this_build_will_embody_it": "readResource coaching."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-12-06T00:13:20Z",
    "why_it_governs": "The guard replays the appended attempt/result events; nothing is edited.",
    "how_this_build_will_embody_it": "Read of events, no update."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-06T00:13:20Z",
    "why_it_governs": "Counts only; no comment text or customer data leaves.",
    "how_this_build_will_embody_it": "Test asserts no text."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-06T00:13:20Z",
    "why_it_governs": "No problem surfaced by the System.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-06T00:13:20Z",
    "why_it_governs": "Guide: counts and times, no verdicts or targets.",
    "how_this_build_will_embody_it": "DoorAverages copy."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-06T00:13:20Z",
    "why_it_governs": "Honest: untimed pitches say so; times say where they're measured from; a missing time is '—', never 0.",
    "how_this_build_will_embody_it": "UI copy, averageFieldStats test."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-06T00:13:20Z",
    "why_it_governs": "Measurement: each average states how many pitches it rests on.",
    "how_this_build_will_embody_it": "firstQuestionFrom/pitchStartFrom."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-12-06T00:13:20Z",
    "why_it_governs": "Checklist: founder decision recorded (keep word times).",
    "how_this_build_will_embody_it": "Memory + trigger."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-06T00:13:20Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-06T00:13:20Z",
    "why_it_governs": "Citations require a session read.",
    "how_this_build_will_embody_it": "Every § and A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-06T00:13:20Z",
    "why_it_governs": "The bound is code with a test that fails without it.",
    "how_this_build_will_embody_it": "Mutation check recorded in commands."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-06T00:13:20Z",
    "why_it_governs": "A backfill run only from a local script is not part of the product.",
    "how_this_build_will_embody_it": "Wired into the pitch cron (invariant:audit enforced it)."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-06T00:13:20Z",
    "why_it_governs": "'Verified' means npm run check, named.",
    "how_this_build_will_embody_it": "Ran npm run check before commit."
  },
  {
    "id": "A35",
    "source_file": "ThinkerThinker.md",
    "line_range": "900-919",
    "read_at": "2026-12-06T00:13:20Z",
    "why_it_governs": "Named the reliance: re-reading A39 for this build changed the design (residual → fixed).",
    "how_this_build_will_embody_it": "findings (1)."
  },
  {
    "id": "A39",
    "source_file": "ThinkerThinker.md",
    "line_range": "1026-1041",
    "read_at": "2026-12-06T00:13:20Z",
    "why_it_governs": "Rep/customer comes from the recording's speakers plus the read's one rep pick; no per-line guessing.",
    "how_this_build_will_embody_it": "doorConversation returns null without a named rep (tested)."
  }
]
```
