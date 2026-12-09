---
started_at: 2026-12-09T20:49:58Z
trigger: Founder 2026-12-10: 'This is an urgent matter, review all system feature, and parameter and make sure that they are working in order' and 'we can not afford to showcase a poorly built product to our clients'. Two read-only audits (phone flows; server pitch pipeline) plus the founder picker 2026-12-10 'Recover it as a call'.
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - Demo-readiness sweep: recordings, doors and pitches that were lost, stuck or misreported

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: Phone: an interrupted or failed-save recording can only be saved, never orphaned by a new Start; a stopped pitch keeps its recovery marker until saved and recovery says it was a pitch; door and write senders pause ten minutes after a sign-in refusal instead of stopping until restart, and a sign-in clears the door pause; the Door Log reads its local list and the server total together on focus, after each send and after undo; the pitch page re-reads itself while analysis runs. Server: speech-to-text unavailability (key, credit, rate, 5xx, unreachable) defers a pitch like an AI outage; /api/health reports transcription and scheduledJobs.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: Founder 2026-12-10 (urgent full review before client demos).
- why-this-problem-exists: Each of these either lost a rep's recording or pitch, held their doors off the manager's view until a force-quit, showed a wrong count, or showed a page that never changed — the things a client would see in a demo. The pitch pipeline failed every pitch recorded during an ElevenLabs outage or lapsed balance, permanently.
- record-consulted: [OBSERVED] record.tsx: after an interruption the button fell back to Start, and startInner overwrote the in-flight marker; stop() returned early when not recording. [OBSERVED] knock-sweep.ts and outbox.ts: stoppedUntilRestart, reset only in tests or by a manual send; outbox marked each refused entry blocked 'needs-shim' permanently. [OBSERVED] doors.tsx: server totals re-read only when queue.length changed; the sender never told the screen. [OBSERVED] pitch/[pitchId].tsx: loaded once on focus. [OBSERVED] worker.ts: the STT catch re-wrapped every error as a plain Error; only LlmError outages deferred. [OBSERVED] health/route.ts: no ELEVENLABS_API_KEY or CRON_SECRET flag.
- conflicts-with-framework: NONE.
- ambiguities: Phone audit #5 (no-goal dead end) not reachable: dayTargetData.ts derives a goal when no manager goal exists. Not run on a device: the interruption and sender changes are covered by unit and source tests only. Server audit #2 (no AI key) and #4 (debrief saved with only the talk ratio when the AI is down) are recorded as residuals.

## FOUR-LAYER
1. build-structure: one queue-wide pause rule shared by the three senders; one error type decides STT unavailability.
2. operational-effect: recordings, pitches and doors arrive; counts match the server.
3. composition: Doors -> pitch -> back shows the new totals; a re-signed-in rep's queue drains.
4. UI: honest status lines ('Stopped — not saved yet', 'This page updates by itself').

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-09T20:50:00Z",
    "why_it_governs": "Every audit finding was checked in the code before a change; one (#5) was refuted.",
    "how_this_build_will_embody_it": "ambiguities."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-09T20:50:00Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at and compared byte-for-byte with HEAD."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-09T20:50:00Z",
    "why_it_governs": "Outside view: what a client sees in a demo — a lost pitch, a wrong count, a page that never changes.",
    "how_this_build_will_embody_it": "why."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-09T20:50:00Z",
    "why_it_governs": "Holistic: the same stop-until-restart flaw was found in the outbox beside the door sender and fixed in both.",
    "how_this_build_will_embody_it": "record."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-09T20:50:00Z",
    "why_it_governs": "Rep flow: Doors -> record pitch -> outcome -> back to Doors with the totals moved -> open the pitch and watch the scores arrive.",
    "how_this_build_will_embody_it": "layers."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-09T20:50:00Z",
    "why_it_governs": "Proactive: two audits run, findings verified, adjacent outbox flaw found.",
    "how_this_build_will_embody_it": "findings."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-09T20:50:00Z",
    "why_it_governs": "External config: health now reports ELEVENLABS_API_KEY and CRON_SECRET, the pipeline's hard requirements; Sentry/email recorded as founder actions.",
    "how_this_build_will_embody_it": "residual."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-09T20:50:00Z",
    "why_it_governs": "Ground-up: storage keys first, then the recorder lifecycle, then the screen.",
    "how_this_build_will_embody_it": "record."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-09T20:50:00Z",
    "why_it_governs": "One verdict each: SttUnavailableError decides STT unavailability; the health flags mirror the guards term for term.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-12-09T20:50:00Z",
    "why_it_governs": "No event or row semantics changed; deferral keeps the pitch's status and attempt count.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-09T20:50:00Z",
    "why_it_governs": "Erasure unaffected: no data path changed.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-09T20:50:00Z",
    "why_it_governs": "Understanding gate unaffected, verdict: no problem surfacing changes.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-09T20:50:00Z",
    "why_it_governs": "Guide-don't-overtake unaffected: no AI.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-09T20:50:00Z",
    "why_it_governs": "Control window unaffected, verdict: no AI is called.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-09T20:50:00Z",
    "why_it_governs": "Measurement unaffected: display only.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-12-09T20:50:00Z",
    "why_it_governs": "Checklist run; no founder decision was needed (no choice among courses).",
    "how_this_build_will_embody_it": "request."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-09T20:50:00Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-09T20:50:00Z",
    "why_it_governs": "Citations require a session read; every cited § and A is in this manifest.",
    "how_this_build_will_embody_it": "Every § and A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-09T20:50:00Z",
    "why_it_governs": "Each new test fails if its fix is reverted (source and behaviour tests).",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-09T20:50:00Z",
    "why_it_governs": "Reachable: mobile tests run in the app's npm test and CI.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-09T20:50:00Z",
    "why_it_governs": "'Verified' means the named commands with exit codes.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A35",
    "source_file": "ThinkerThinker.md",
    "line_range": "900-919",
    "read_at": "2026-12-09T20:50:00Z",
    "why_it_governs": "Named the reliance: the knock pause assumes a refusal is usually an expired sign-in; a real refusal is retried every ten minutes.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "A39",
    "source_file": "ThinkerThinker.md",
    "line_range": "1026-1041",
    "read_at": "2026-12-09T20:50:00Z",
    "why_it_governs": "AI surface unaffected: no prompt or model input changes.",
    "how_this_build_will_embody_it": "scope."
  }
]
```
