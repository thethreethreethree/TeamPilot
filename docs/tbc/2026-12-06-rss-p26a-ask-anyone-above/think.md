---
started_at: 2026-12-05T23:05:00Z
trigger: Feature-menu reconciliation 2026-12-06 (62 DESIGNED rows checked against the code; 3 spot-checked by hand): line 66 'Request feedback from anyone above you' was PARTIAL - the request went to the rep's manager, or every manager.
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - Ask anyone above you - a rep picks who in their reporting line gets the feedback request

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: feedback-request route (managersAbove walk, recipientId validated against it, askable on GET); FeedbackRequest.tsx Ask picker and named waiting line; route + render tests; build order 26a; feature menu.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: Close the plan's own PARTIAL row: F16.1 'request feedback from anyone above you'.
- why-this-problem-exists: Phase 4 stored the rep's manager_id (or null) as recipient; the rep could not reach a manager's manager when their own manager was away or the wrong person to ask.
- record-consulted: Agent sweep of 02-FEATURE-MENU (59 built, 2 partial, 1 not built by founder choice 2026-08-29); spot-checks: closeWithOutcome() has no caller, feedback-request reads manager_id only, trim route + call-page link exist. Inbox already marks a request 'to you' when recipient_id is the viewer and lists requests from every rep in the viewer's tree; notifyFeedbackRequested rings a named recipient.
- conflicts-with-framework: NONE.
- ambiguities: Who counts as 'above you' is the reporting tree (manager_id chain) - the plan's own wording; company admins outside the chain are not offered [INFERRED from 'above you']. Methodology read at read_at.

## FOUR-LAYER
1. build-structure: a bounded upward walk (one company-pinned read per level, max 20, loop-safe); no schema change.
2. operational-effect: the chosen higher-up gets the bell and the inbox item; anyone else is refused 400.
3. composition: inbox, open/closed rule and notifications unchanged and already keyed on recipient_id.
4. UI: an 'Ask' select only when 2+ managers are above; the waiting line names who was asked.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-05T23:09:30Z",
    "why_it_governs": "Understand first: measured the stored recordings before building.",
    "how_this_build_will_embody_it": "Read-only probe, counts only."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-05T23:09:30Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at, after started_at."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-05T23:09:30Z",
    "why_it_governs": "Outside view: a manager wants to know when the rep asked and whether they closed, not a score.",
    "how_this_build_will_embody_it": "Tiles + averages."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-05T23:09:30Z",
    "why_it_governs": "Holistic: transcript text, redaction, scores, role play and retries unchanged; callers of transcribeSpeech unchanged.",
    "how_this_build_will_embody_it": "transcribeSpeech wraps the timed call."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-05T23:09:30Z",
    "why_it_governs": "Four layers checked; 'At the door' shows on the pitch page at phone width.",
    "how_this_build_will_embody_it": "PitchDetail."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-05T23:09:30Z",
    "why_it_governs": "Proactive: found the glued-words gap and the A39 attribution limit.",
    "how_this_build_will_embody_it": "Findings, R1."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-05T23:09:30Z",
    "why_it_governs": "Fail loud, not silent, on what the code can't control (browser codecs, link expiry).",
    "how_this_build_will_embody_it": "Visible message on the page."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-05T23:09:30Z",
    "why_it_governs": "Ground-up: schema, library, routes, screens.",
    "how_this_build_will_embody_it": "Order of the build."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-05T23:09:30Z",
    "why_it_governs": "The tree decides who is above; the route consumes managersAbove's list, it does not re-derive it per caller.",
    "how_this_build_will_embody_it": "One walk, used for both GET and POST validation."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-12-05T23:09:30Z",
    "why_it_governs": "The guard replays the appended attempt/result events; nothing is edited.",
    "how_this_build_will_embody_it": "Read of events, no update."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-05T23:09:30Z",
    "why_it_governs": "Erasure deletes recordings; the player must not resurrect one.",
    "how_this_build_will_embody_it": "Signing fails on a deleted object -> null -> no player (tested)."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-05T23:09:30Z",
    "why_it_governs": "No problem surfaced by the System.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-05T23:09:30Z",
    "why_it_governs": "Guide: counts and times, no verdicts or targets.",
    "how_this_build_will_embody_it": "DoorAverages copy."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-05T23:09:30Z",
    "why_it_governs": "Honest: untimed pitches say so; times say where they're measured from; a missing time is '—', never 0.",
    "how_this_build_will_embody_it": "UI copy, averageFieldStats test."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-05T23:09:30Z",
    "why_it_governs": "Measurement: each average states how many pitches it rests on.",
    "how_this_build_will_embody_it": "firstQuestionFrom/pitchStartFrom."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-12-05T23:09:30Z",
    "why_it_governs": "Checklist: founder decision recorded (keep word times).",
    "how_this_build_will_embody_it": "Memory + trigger."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-05T23:09:30Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-05T23:09:30Z",
    "why_it_governs": "Citations require a session read.",
    "how_this_build_will_embody_it": "Every § and A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-05T23:09:30Z",
    "why_it_governs": "The bound is code with a test that fails without it.",
    "how_this_build_will_embody_it": "Mutation check recorded in commands."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-05T23:09:30Z",
    "why_it_governs": "A backfill run only from a local script is not part of the product.",
    "how_this_build_will_embody_it": "Wired into the pitch cron (invariant:audit enforced it)."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-05T23:09:30Z",
    "why_it_governs": "'Verified' means npm run check, named.",
    "how_this_build_will_embody_it": "Ran npm run check before commit."
  },
  {
    "id": "A35",
    "source_file": "ThinkerThinker.md",
    "line_range": "900-919",
    "read_at": "2026-12-05T23:09:30Z",
    "why_it_governs": "Named the reliance: re-reading A39 for this build changed the design (residual → fixed).",
    "how_this_build_will_embody_it": "findings (1)."
  },
  {
    "id": "A39",
    "source_file": "ThinkerThinker.md",
    "line_range": "1026-1041",
    "read_at": "2026-12-05T23:09:30Z",
    "why_it_governs": "Rep/customer comes from the recording's speakers plus the read's one rep pick; no per-line guessing.",
    "how_this_build_will_embody_it": "doorConversation returns null without a named rep (tested)."
  }
]
```
