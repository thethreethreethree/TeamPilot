---
started_at: 2026-12-08T01:16:58Z
trigger: Founder relayed a tester's feedback on the iOS app (2026-12-08): sessions can't be found; reps must be able to tap the goal and set it for the day; recordings should send at once instead of piling up as 'waiting to be sent' (35 on the tester's screen). Founder pickers: Sessions as a fourth tab; rep sets today only.
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - Reps find their sessions, set today's goal from the home card, and recordings send without a tap

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: Phone: Sessions tab shown in Macro Mode too (four tabs). Auto-send runs right after a recording is saved, sweeps every 90 s while the app is open and online, keeps trying hourly after four failed tries instead of stopping, and a 401/403/404 pauses sending 10 minutes instead of until restart; a recording saved while a sweep runs is sent as soon as that sweep ends (one follow-up, only for a save); the banner says sending is automatic. Goal: migration 0455 rep_day_goal_choices (append-only, own row, own company, within a day of today; read by the rep or a same-company admin in their tree); POST /api/coach/doorlog/rep-goal/today; the day target applies the rep's latest choice over the day's frozen ratios with goalBasis 'rep'; the home card is a control that opens a 1-100 editor, saves, and reloads; the basis line says the goal is the rep's for today.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: Founder: apply the revisions the feedback needs, then audit the system; the sales team must be able to show the product at the Blitz/expo.
- why-this-problem-exists: Each point is a rep stalling mid-workflow: a session list they can't reach, a goal they can't own, and recordings that wait for a tap that nobody knows to make. At an expo those are the first three things a prospect sees fail.
- record-consulted: (tabs)/_layout.tsx hid Sessions with href null in Macro Mode and no pane linked to it. auto-send.ts: sweeps only on start/foreground/online, cap of 4 tries with no further retry, any 401/403/404 stopped sending for the session. 0247/0274: manager goal standing until changed and rep_day_target frozen per day; the PATCH route refuses reps.
- conflicts-with-framework: NONE.
- ambiguities: Why the tester had 35 waiting recordings was not observed on their phone; the three causes above are read from the code [INFERRED], and all three are fixed.

## FOUR-LAYER
1. build-structure: the goal is a new append-only fact applied over the frozen target, not an edit; auto-send rules stay in the one module.\n2. operational-effect: route, overlay and policies tested end to end against real Postgres; the phone suite covers the input rule, basis line and card wiring.\n3. composition: saving a goal reloads every number on the home screen; tomorrow the manager's or derived goal returns on its own; recordings leave the phone without the rep visiting the Recordings screen.\n4. UI: the card says 'Tap to set today's goal', the editor uses the number pad and says the goal lasts today.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-08T01:16:59Z",
    "why_it_governs": "Read the tab layout, auto-send module and goal tables before changing anything; each complaint had a cause in the code rather than in the tester's use.",
    "how_this_build_will_embody_it": "record."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-08T01:16:59Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at and compared byte-for-byte with HEAD."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-08T01:16:59Z",
    "why_it_governs": "Outside view: a new rep at an expo, not the builder who knows Macro Mode hides a tab, is the reader of these screens.",
    "how_this_build_will_embody_it": "why."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-08T01:16:59Z",
    "why_it_governs": "Holistic: the goal choice never edits the frozen target or the manager's setting, so manager views and tomorrow's target are unaffected; auto-send changes keep the same pause-on-auth-failure safety.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-08T01:16:59Z",
    "why_it_governs": "Traced before and after each fix: record -> save -> sent; home -> tap goal -> save -> every dial follows; sessions tab reachable from both bars.",
    "how_this_build_will_embody_it": "layers."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-08T01:16:59Z",
    "why_it_governs": "Proactive: found and fixed the overlay's over-broad missing-table check while testing it.",
    "how_this_build_will_embody_it": "findings."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-08T01:16:59Z",
    "why_it_governs": "External config: migration 0455 must be applied to production; until then the route answers 503 and the phone says the feature isn't on yet — loud, not silent. Applied in this ship.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-08T01:16:59Z",
    "why_it_governs": "Ground-up: the audit started at the database rules the phone copies.",
    "how_this_build_will_embody_it": "trigger."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-08T01:16:59Z",
    "why_it_governs": "The day target route returns the verdict (salesGoal, goalBasis 'rep'); the phone shows it and does not recompute which goal applies.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-12-08T01:16:59Z",
    "why_it_governs": "Append-only: each goal choice is a new row; no update or delete, enforced by rules and tested as reader and owner.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-08T01:16:59Z",
    "why_it_governs": "Erasure unaffected, verdict: a sales goal is not customer personal data.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-08T01:16:59Z",
    "why_it_governs": "Understanding gate unaffected, verdict: no problem surfacing changes.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-08T01:16:59Z",
    "why_it_governs": "Guide-don't-overtake: the rep owns their day's goal instead of only receiving one; the manager's goal stays theirs.",
    "how_this_build_will_embody_it": "why."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-08T01:16:59Z",
    "why_it_governs": "Control window unaffected, verdict: no AI guidance is turned on by any change here.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-08T01:16:59Z",
    "why_it_governs": "Measurement: every rep choice is kept on the record, so a goal the rep set is distinguishable from one given when results are read.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-12-08T01:16:59Z",
    "why_it_governs": "Checklist run; the two real decisions (where Sessions lives, who sets the goal) went to the founder as pickers and are followed.",
    "how_this_build_will_embody_it": "trigger."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-08T01:16:59Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-08T01:16:59Z",
    "why_it_governs": "Citations require a session read; this read caught the wrong A39 citation.",
    "how_this_build_will_embody_it": "Every § and A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-08T01:16:59Z",
    "why_it_governs": "Each mutant on the migration, route, overlay and phone rules failed its test; two survivors exposed a missing owner-level check, which was added.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-08T01:16:59Z",
    "why_it_governs": "Reachable: harness and vitest run in the website check and CI; the phone suite runs in the app.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-08T01:16:59Z",
    "why_it_governs": "'Verified' means the named commands with exit codes.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A35",
    "source_file": "ThinkerThinker.md",
    "line_range": "900-919",
    "read_at": "2026-12-08T01:16:59Z",
    "why_it_governs": "Named the reliance: the phone changes reach reps only through the founder's next store build.",
    "how_this_build_will_embody_it": "remediate."
  },
  {
    "id": "A39",
    "source_file": "ThinkerThinker.md",
    "line_range": "1026-1041",
    "read_at": "2026-12-08T01:16:59Z",
    "why_it_governs": "Not an AI surface, verdict: a number, a tab and an upload schedule.",
    "how_this_build_will_embody_it": "scope."
  }
]
```
