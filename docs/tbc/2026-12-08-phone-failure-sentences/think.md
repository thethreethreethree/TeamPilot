---
started_at: 2026-12-08T17:59:56Z
trigger: Founder 2026-12-08: 'make sure ... the system is operational 100% operational'. Walking the app in the simulator showed the call screen's comments failing, Home printing a native exception, and back buttons reading '(tabs)'.
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - The phone says why a read failed instead of printing the error, and back buttons say Back

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: Phone only: call-comments.tsx uses reachError; day-target, after-pitch, metrics, rep-goal and voice-enrollment API results pass only a sentence written for a person (humanError), dropping raw native exceptions; the tab group gets a title so pushed screens' back buttons read 'Back'. No server, schema or AI change.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: Founder message 2026-12-08 (system 100% operational).
- why-this-problem-exists: Diagnosed from the record before changing anything: the comments read failed because the simulator had no network route (a temporary console.warn, read from Metro's log, said: 'fetch failed: UnexpectedException: The Internet connection appears to be offline'), not because of the route or RLS (production probe: every table readable at aal1 and aal2). The defect that remained was what the rep read: a generic sentence on one panel and the raw native exception on Home, where five API helpers passed e.message straight to the screen.
- record-consulted: call-comments.tsx caught every failure into a boolean; day-target-api.ts:34 and four peers returned e instanceof Error ? e.message; reach-failure.ts already existed and was used by 15 screens; (app)/_layout.tsx declared (tabs) with no title, so iOS used the folder name as the back label.
- conflicts-with-framework: NONE.
- ambiguities: The simulator kept reporting 'No network route' after a reboot and a CoreSimulator restart while the Mac reached elostate.com (6/6 HTTP 200); a host-side simulator fault, recorded, not fixed. Because the phone's network monitor still said online, the comments panel says 'this phone says its connection is fine' — reach-failure's stated limit.

## FOUR-LAYER
1. build-structure: the remaining screens use the one shared failure-sentence rule instead of their own.
2. operational-effect: a failed read shows a sentence a person can act on, never a native exception.
3. composition: the comments panel reloads when the connection state changes (online is a dependency of load).
4. UI: back buttons read 'Back'; seen in the simulator.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-08T17:59:58Z",
    "why_it_governs": "Read the record before changing anything: production probe of the comment tables, the route, then the app's own error text via Metro.",
    "how_this_build_will_embody_it": "why."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-08T17:59:58Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at and compared byte-for-byte with HEAD."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-08T17:59:58Z",
    "why_it_governs": "Outside view: a rep reads 'fetch failed: UnexpectedException' and has no idea what to do.",
    "how_this_build_will_embody_it": "findings."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-08T17:59:58Z",
    "why_it_governs": "Holistic: the shared reach-failure rule was reused, not a new one; four peer helpers with the same raw-message shape were found and fixed.",
    "how_this_build_will_embody_it": "record."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-08T17:59:58Z",
    "why_it_governs": "Rep flow: open a call or Home with a bad connection, read a sentence that says what to do, tap Try again.",
    "how_this_build_will_embody_it": "layers."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-08T17:59:58Z",
    "why_it_governs": "Searched the neighbours of the Home fix: eight places pass e.message; the four that reach a screen were fixed, the rest recorded.",
    "how_this_build_will_embody_it": "residual."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-08T17:59:58Z",
    "why_it_governs": "No external config involved; the simulator network fault is host environment, recorded.",
    "how_this_build_will_embody_it": "ambiguities."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-08T17:59:58Z",
    "why_it_governs": "Ground-up: ruled out the database (probe), then the route, then the app, before touching the screen.",
    "how_this_build_will_embody_it": "why."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-08T17:59:58Z",
    "why_it_governs": "One verdict: screens consume reachError/humanError instead of each re-deciding what sentence an error deserves.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-12-08T17:59:58Z",
    "why_it_governs": "No events or data written; display only.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-08T17:59:58Z",
    "why_it_governs": "Erasure unaffected: no data path changed.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-08T17:59:58Z",
    "why_it_governs": "Understanding gate unaffected, verdict: no problem surfacing changes.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-08T17:59:58Z",
    "why_it_governs": "Guide-don't-overtake unaffected: no AI.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-08T17:59:58Z",
    "why_it_governs": "Control window unaffected, verdict: no AI is called.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-08T17:59:58Z",
    "why_it_governs": "Measurement unaffected: display only.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-12-08T17:59:58Z",
    "why_it_governs": "Checklist run; no founder decision was needed (no choice among courses).",
    "how_this_build_will_embody_it": "request."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-08T17:59:58Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-08T17:59:58Z",
    "why_it_governs": "Citations require a session read; every cited § and A is in this manifest.",
    "how_this_build_will_embody_it": "Every § and A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-08T17:59:58Z",
    "why_it_governs": "The new error-message test fails if a native exception were kept as a sentence (it asserts undefined).",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-08T17:59:58Z",
    "why_it_governs": "Reachable: mobile tests run in the app's npm test and CI.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-08T17:59:58Z",
    "why_it_governs": "'Verified' means the named commands with exit codes.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A35",
    "source_file": "ThinkerThinker.md",
    "line_range": "900-919",
    "read_at": "2026-12-08T17:59:58Z",
    "why_it_governs": "Named the reliance: Metro in CI mode does not watch files; without knowing it the simulator showed stale code.",
    "how_this_build_will_embody_it": "findings."
  },
  {
    "id": "A39",
    "source_file": "ThinkerThinker.md",
    "line_range": "1026-1041",
    "read_at": "2026-12-08T17:59:58Z",
    "why_it_governs": "AI surface unaffected: no prompt, model input or coaching text changes; only how a failed read is worded on the phone.",
    "how_this_build_will_embody_it": "scope."
  }
]
```
