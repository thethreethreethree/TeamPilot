---
started_at: 2026-12-09T20:56:00Z
trigger: Founder 2026-12-10 urgent full review before client demos; third read-only audit (home, sessions, call detail).
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - Call, sessions and home screens: a changed outcome is never overwritten, and each screen shows what is true

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: Phone only: the call's outcome row tracks what it has handed off (outcome and amount) and compares amounts as numbers; the close-time save only re-sends an amount while the outcome is still Sold; the amount field follows the outcome the rep picked, offline too; the sessions list re-reads at once after a change on a call (sessions-stale.ts); the transcript note stops promising 'a few minutes' once the screen has stopped waiting; 'Try now' says why it could not send; the home warning counts every unsent door.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: Founder 2026-12-10 (urgent review; no poorly built product in front of clients).
- why-this-problem-exists: The close-time save could replace the outcome a rep had just chosen with Sold on the server — a wrong number in the manager's view and the rep's pay figures. The rest were screens that showed something untrue in a demo: an old row, a contradiction, a dead button, a missing warning.
- record-consulted: [OBSERVED] [id].tsx OutcomeRow: unsaved = parsed !== session.deal_value (number vs a numeric that can arrive as text); the unmount cleanup called onSet('sold', amount) whenever unsaved; the amount field rendered only for session.outcome === 'sold'. [OBSERVED] sessions.tsx: focus re-read gated by REFETCH_AFTER_MS (15 s). [OBSERVED] the transcript note's text was fixed at build time while the banner reported giving up. [OBSERVED] 'Try now' ignored runOutbox's result. [OBSERVED] index.tsx counted only today's unsent doors.
- conflicts-with-framework: NONE.
- ambiguities: Not fixed: sessions list not refreshing when an upload finishes while the rep is on it ([INFERRED]; pull-to-refresh and focus still work); rows keyed by index resetting the player when the cached copy is replaced (minor). Not run on a device.

## FOUR-LAYER
1. build-structure: one handed-off baseline in the outcome row, reset during render from the server's values.
2. operational-effect: the outcome the rep chose is the one the server keeps; the amount can be entered offline.
3. composition: call -> back -> sessions list shows the change at once.
4. UI: honest notes and notices.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-09T20:56:02Z",
    "why_it_governs": "Each finding was read end to end in the code before a change; the numeric-as-text cause was found by the type checker during the fix.",
    "how_this_build_will_embody_it": "record."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-09T20:56:02Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at and compared byte-for-byte with HEAD."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-09T20:56:02Z",
    "why_it_governs": "Outside view: what a client sees in a demo — a lost pitch, a wrong count, a page that never changes.",
    "how_this_build_will_embody_it": "why."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-09T20:56:02Z",
    "why_it_governs": "Holistic: the outcome row's baseline also fixes the 'Saved' line and the picker's shown value; the sessions flag is set only after a server write.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-09T20:56:02Z",
    "why_it_governs": "Rep flow: open a call, set Sold and an amount (online or not), go back, and the list shows it.",
    "how_this_build_will_embody_it": "layers."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-09T20:56:02Z",
    "why_it_governs": "Third audit run on the screens the first could not cover; findings verified before fixing.",
    "how_this_build_will_embody_it": "trigger."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-09T20:56:02Z",
    "why_it_governs": "No external config involved; production health flags from the previous build confirmed live.",
    "how_this_build_will_embody_it": "findings."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-09T20:56:02Z",
    "why_it_governs": "Ground-up: storage keys first, then the recorder lifecycle, then the screen.",
    "how_this_build_will_embody_it": "record."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-09T20:56:02Z",
    "why_it_governs": "One baseline: the outcome row reads its own handed-off values; the list reads one stale flag set by the writer.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-12-09T20:56:02Z",
    "why_it_governs": "No event or row semantics changed; deferral keeps the pitch's status and attempt count.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-09T20:56:02Z",
    "why_it_governs": "Erasure unaffected: no data path changed.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-09T20:56:02Z",
    "why_it_governs": "Understanding gate unaffected, verdict: no problem surfacing changes.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-09T20:56:02Z",
    "why_it_governs": "Guide-don't-overtake unaffected: no AI.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-09T20:56:02Z",
    "why_it_governs": "Control window unaffected, verdict: no AI is called.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-09T20:56:02Z",
    "why_it_governs": "Measurement unaffected: display only.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-12-09T20:56:02Z",
    "why_it_governs": "Checklist run; no founder decision was needed (no choice among courses).",
    "how_this_build_will_embody_it": "request."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-09T20:56:02Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-09T20:56:02Z",
    "why_it_governs": "Citations require a session read; every cited § and A is in this manifest.",
    "how_this_build_will_embody_it": "Every § and A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-09T20:56:02Z",
    "why_it_governs": "The new tests fail if any of the six fixes is reverted.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-09T20:56:02Z",
    "why_it_governs": "Reachable: mobile tests run in the app's npm test and CI.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-09T20:56:02Z",
    "why_it_governs": "'Verified' means the named commands with exit codes.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A35",
    "source_file": "ThinkerThinker.md",
    "line_range": "900-919",
    "read_at": "2026-12-09T20:56:02Z",
    "why_it_governs": "Named the reliance: onSet does not throw on a server rejection (keepOrExplain), so 'handed off' means queued or posted, the same as the old 'Saved' line.",
    "how_this_build_will_embody_it": "record."
  },
  {
    "id": "A39",
    "source_file": "ThinkerThinker.md",
    "line_range": "1026-1041",
    "read_at": "2026-12-09T20:56:02Z",
    "why_it_governs": "AI surface unaffected: no prompt or model input changes.",
    "how_this_build_will_embody_it": "scope."
  }
]
```
