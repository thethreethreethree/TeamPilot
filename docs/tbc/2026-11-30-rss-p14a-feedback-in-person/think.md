---
started_at: 2026-11-30T02:05:00Z
trigger: Founder picker "Coaching gaps (Recommended)" (RSS plan Phase 14a; Gong F16.3, F16.8).
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - Feedback given in person; fuller coaching metrics

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: 0415 call_feedback_marks; feedback.ts (feedback_in_person, inPersonEvents, paged reads, two totals); /api/coach/remote/:id/feedback-mark; FeedbackMark on the call page; coaching-metrics call type + columns + CSV; CoachingInbox.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: per-call "feedback given in person" (F16.3) and the missing coaching-metrics columns and call filter (F16.8).
- why-this-problem-exists: only pattern-level coaching could be marked; per call, only comments, overrides and dispute answers existed, so in-person coaching was invisible.
- record-consulted: gap scan rows F16.3/F16.8, gong-teardown F16.3/F16.8, feedback.ts, coaching-metrics route, FeedbackRequest, 0278.
- conflicts-with-framework: NONE.
- ambiguities: NONE ("Calls attended" left out: no attendance record).

## FOUR-LAYER
1. build-structure: one append-only table, one pure reader, one route.
2. operational-effect: the mark counts as feedback and answers a request.
3. synergetic-comp: beside Request feedback; the inbox and the rep's coaching page read it through the same events.
4. surface: one button; the rep sees "Coached in person".

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-11-30T02:06:00Z",
    "why_it_governs": "Understand first: the gap scan showed in-person coaching (a ride-along, a 1:1) left no trace, so a manager who coaches face to face read as 'no feedback' and the rep's request stayed open.",
    "how_this_build_will_embody_it": "A mark on the call, read into the same coaching events every count uses."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-11-30T02:06:00Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at, after started_at."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-11-30T02:06:00Z",
    "why_it_governs": "Outside view: a mark is a manager's claim the system can't check; it holds no words and is shown to the rep, so it can't be used quietly.",
    "how_this_build_will_embody_it": "The rep sees every mark on their call."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-11-30T02:06:00Z",
    "why_it_governs": "Holistic: the new event kind flows into feedbackTotals, coachingByRep, request answers, my-coaching and the inbox, all through loadCoachingEvents.",
    "how_this_build_will_embody_it": "One reader, one rule (gongRules); every consumer gets it."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-11-30T02:06:00Z",
    "why_it_governs": "Four layers: an append-only table with RLS; the mark counts and closes requests; it sits beside Request feedback on the call page; a button with a plain sentence of what it does.",
    "how_this_build_will_embody_it": "FeedbackMark under FeedbackRequest; the metrics table gains two columns and a call filter."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-11-30T02:06:00Z",
    "why_it_governs": "Proactive: loadCoachingEvents read comments, overrides and answers unpaged — 150 calls can pass PostgREST's 1000 rows and undercount silently.",
    "how_this_build_will_embody_it": "Those reads now page by the unique id."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-11-30T02:06:00Z",
    "why_it_governs": "External config: the feature needs only migration 0415 in the database, applied and verified live before the commit; no dashboard, env or webhook setting.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-11-30T02:06:00Z",
    "why_it_governs": "The gap scan (ground-up audit layer) named this row PARTIAL.",
    "how_this_build_will_embody_it": "Row moves to built."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-11-30T02:06:00Z",
    "why_it_governs": "Single source: whether a mark stands is decided once (inPersonEvents) and used by the route and the metrics alike.",
    "how_this_build_will_embody_it": "The route's GET uses inPersonEvents."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-11-30T02:06:00Z",
    "why_it_governs": "Append-only: a mark and its withdrawal are rows; no update or delete (rules), proven live.",
    "how_this_build_will_embody_it": "Probe: update/delete change nothing."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-11-30T02:06:00Z",
    "why_it_governs": "Erasure: no text column — no customer words are stored, so erasure has nothing to reach.",
    "how_this_build_will_embody_it": "No text column in 0415."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-11-30T02:06:00Z",
    "why_it_governs": "No problem is surfaced to users by a mark.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-11-30T02:06:00Z",
    "why_it_governs": "Guide, don't overtake: the manager decides to mark; nothing is inferred.",
    "how_this_build_will_embody_it": "Only a click makes a mark."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-11-30T02:06:00Z",
    "why_it_governs": "No claim the system can't back: 'Calls attended' isn't shown, because attendance isn't recorded.",
    "how_this_build_will_embody_it": "Left out of the metrics, stated in the plan."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-11-30T02:06:00Z",
    "why_it_governs": "Measurement: the in-person count sits in its own column, so a team's comment-based numbers stay comparable with before.",
    "how_this_build_will_embody_it": "callsInPerson separate from callsWithComments."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-11-30T02:06:00Z",
    "why_it_governs": "Checklist: built from the founder's 'Coaching gaps' pick; written into the plan first.",
    "how_this_build_will_embody_it": "07-BUILD-ORDER Phase 14; 02-FEATURE-MENU rows."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-11-30T02:06:00Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-11-30T02:06:00Z",
    "why_it_governs": "Citations require a session read.",
    "how_this_build_will_embody_it": "Every §/A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-11-30T02:06:00Z",
    "why_it_governs": "A lesson sits in a gate: who may mark is the insert policy, not the route.",
    "how_this_build_will_embody_it": "Probe as manager, rep and wrong rep."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-11-30T02:06:00Z",
    "why_it_governs": "Schema-complete is not built: the button is on the call page and the counts in the inbox.",
    "how_this_build_will_embody_it": "FeedbackMark; CoachingInbox columns."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-11-30T02:06:00Z",
    "why_it_governs": "Verified means the canonical command ran.",
    "how_this_build_will_embody_it": "npm run check, exit code read, before the commit."
  }
]
```
