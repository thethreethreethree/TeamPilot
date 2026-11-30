---
started_at: 2026-11-30T02:50:00Z
trigger: Founder picker "Coaching gaps (Recommended)" (RSS plan Phase 14c; Gong F17.12).
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - Practice the next call, built from the deal

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: dealDryRun.ts (readableDealBrief, scrubNames, buildDryRun); GET /api/coach/remote/prospects/:pid/dry-run; brief route uses readableDealBrief; roleplay page ?deal=; "Practice the next call" in the deal panel.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: a practice of a specific upcoming call with the deal's context, no setup (F17.12).
- why-this-problem-exists: practice was per stage (generic scenario); the deal's people and risks never reached the roleplay.
- record-consulted: roleplay page and route (persona ≤200, situation ≤600, nothing saved), stage-practice, dealBrief.ts, 0411, accounts.ts contactsOfDeal, practiceScenario.ts stripPersonalDetails, gong-teardown F17.12.
- conflicts-with-framework: NONE.
- ambiguities: no calendar sync exists, so "upcoming meeting" is the deal's next call.

## FOUR-LAYER
1. build-structure: pure builder; no storage.
2. operational-effect: the roleplay opens with the deal's context.
3. synergetic-comp: from the deal panel; back to the deal after.
4. surface: one button; a card saying what it was built from.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-11-30T02:51:00Z",
    "why_it_governs": "Understand first: stage practice (0310) tied a deal only to a stage's generic scenario; nothing replicated the deal's own people and open risks, which is what a dry run is for.",
    "how_this_build_will_embody_it": "The practice is built from the deal's stage, contacts and brief."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-11-30T02:51:00Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at, after started_at."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-11-30T02:51:00Z",
    "why_it_governs": "Outside view: a persona built from customer data is where personal details would leak into an AI prompt and a screen.",
    "how_this_build_will_embody_it": "Names, emails, links and long numbers are removed, and the route test checks no name gets through."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-11-30T02:51:00Z",
    "why_it_governs": "Holistic: the brief-read rule (0411: none if a quoted call is hidden) lived inline in the brief route; a second reader would have re-derived it.",
    "how_this_build_will_embody_it": "readableDealBrief, used by both routes."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-11-30T02:51:00Z",
    "why_it_governs": "Four layers: no new storage; the roleplay opens seeded; the button sits in the deal panel next to stage practice; a card on the roleplay says what it was built from.",
    "how_this_build_will_embody_it": "Practice the next call → /practice?deal=."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-11-30T02:51:00Z",
    "why_it_governs": "Proactive: the roleplay page's recovery would have resumed an older practice over a ?deal= launch, as it did for ?focus= before.",
    "how_this_build_will_embody_it": "?deal= skips recovery like ?assignment=."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-11-30T02:51:00Z",
    "why_it_governs": "External config: none; the roleplay route and AI keys are already in place and unchanged.",
    "how_this_build_will_embody_it": "No migration, no setting."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-11-30T02:51:00Z",
    "why_it_governs": "The gap scan (ground-up audit layer) named F17.12 PARTIAL.",
    "how_this_build_will_embody_it": "Row moves to built."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-11-30T02:51:00Z",
    "why_it_governs": "Single source: the brief is read by one rule (readableDealBrief); the brief route consumes it rather than keeping its own copy.",
    "how_this_build_will_embody_it": "Refactor with its tests passing."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-11-30T02:51:00Z",
    "why_it_governs": "Append-only: nothing is written.",
    "how_this_build_will_embody_it": "No writes."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-11-30T02:51:00Z",
    "why_it_governs": "Erasure: nothing derived from the customer is stored — no practice row — so there is nothing new for the erasure route to cover.",
    "how_this_build_will_embody_it": "The roleplay route stores no conversation; this route stores nothing."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-11-30T02:51:00Z",
    "why_it_governs": "No problem is surfaced to users.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-11-30T02:51:00Z",
    "why_it_governs": "Guide, don't overtake: the rep chooses to practise; the coach plays the customer.",
    "how_this_build_will_embody_it": "Opt-in button."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-11-30T02:51:00Z",
    "why_it_governs": "No claim the system can't back: without a brief, the practice says so instead of inventing the customer's concerns.",
    "how_this_build_will_embody_it": "'There's no brief for this deal yet…'"
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-11-30T02:51:00Z",
    "why_it_governs": "Measurement: a dry run isn't an assigned attempt, so it isn't counted in practice results.",
    "how_this_build_will_embody_it": "No assignment id; nothing stored."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-11-30T02:51:00Z",
    "why_it_governs": "Checklist: built from the founder's 'Coaching gaps' pick, planned in Phase 14.",
    "how_this_build_will_embody_it": "07-BUILD-ORDER 14c."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-11-30T02:51:00Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-11-30T02:51:00Z",
    "why_it_governs": "Citations require a session read.",
    "how_this_build_will_embody_it": "Every §/A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-11-30T02:51:00Z",
    "why_it_governs": "A lesson sits in a gate: the hidden-call brief rule is now one function every reader calls.",
    "how_this_build_will_embody_it": "readableDealBrief."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-11-30T02:51:00Z",
    "why_it_governs": "Schema-complete is not built: the button is on the deal and the roleplay opens seeded.",
    "how_this_build_will_embody_it": "Both mounted."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-11-30T02:51:00Z",
    "why_it_governs": "Verified means the canonical command ran.",
    "how_this_build_will_embody_it": "npm run check, exit code read, before the commit."
  }
]
```
