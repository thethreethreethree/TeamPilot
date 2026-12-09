---
started_at: 2026-12-09T01:49:34Z
trigger: Founder 2026-12-09: 'we need to make sure it is fully operational.' Follow-on to 5ce229b: a sweep for the same failure-sentence defect on the remaining phone screens.
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - Three more phone screens stop blaming the connection without checking it

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: Phone only: the session screen's load failure (no cached copy) uses reachError instead of the raw e.message; door metrics' fallback uses reachFallback; Home's goal-save fallback uses reachError. A guard test keeps the four swept screens on the shared rule. No server, schema or AI change.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: Founder messages 2026-12-08/09 (system fully operational).
- why-this-problem-exists: The sweep after 5ce229b (grep for 'Check your connection|signal' and for e.message passed to screens) found three screens still asserting a cause the phone never checked, and the session screen printing the raw native exception when a call could not load and no cached copy existed.
- record-consulted: [id].tsx:376 setError(e instanceof Error && e.message ? e.message : 'Check your connection and try again.'); door-metrics-page.tsx:311 'Check your connection and pull down to try again.'; door-home-page.tsx:262 'Could not save your goal. Check your signal and try again.'; reach-failure.ts is the shared rule.
- conflicts-with-framework: NONE.
- ambiguities: sign-in-message.ts and chat-api.ts still say 'check your connection/signal'; they are library helpers with no connection state passed in, recorded as a residual.

## FOUR-LAYER
1. build-structure: four more screens use the one shared failure-sentence rule.
2. operational-effect: a failed load or save names the cause the phone knows, never a raw exception.
3. composition: the session screen's load and the comments panel now say the same kind of sentence.
4. UI: the sentences read as the rest of the app's.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-09T01:49:35Z",
    "why_it_governs": "Read the remaining screens' failure paths before changing them; the grep found the four sites in record.",
    "how_this_build_will_embody_it": "record."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-09T01:49:35Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at and compared byte-for-byte with HEAD."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-09T01:49:35Z",
    "why_it_governs": "Outside view: a rep on good Wi-Fi told to check their signal goes looking for bars that will not help.",
    "how_this_build_will_embody_it": "why."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-09T01:49:35Z",
    "why_it_governs": "Holistic: the shared reach-failure rule was reused, not a new one; four peer helpers with the same raw-message shape were found and fixed.",
    "how_this_build_will_embody_it": "record."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-09T01:49:35Z",
    "why_it_governs": "Rep flow: open a call, metrics or set a goal with a bad connection, read a sentence that says what is known.",
    "how_this_build_will_embody_it": "layers."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-09T01:49:35Z",
    "why_it_governs": "Searched beyond the reported screens for the same shape; found and fixed three, recorded two library helpers.",
    "how_this_build_will_embody_it": "residual."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-09T01:49:35Z",
    "why_it_governs": "No external config involved; the simulator network fault is host environment, recorded.",
    "how_this_build_will_embody_it": "ambiguities."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-09T01:49:35Z",
    "why_it_governs": "Ground-up: the shared rule first (reach-failure.ts), then each screen that bypassed it.",
    "how_this_build_will_embody_it": "record."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-09T01:49:35Z",
    "why_it_governs": "One verdict: screens consume reachError/humanError instead of each re-deciding what sentence an error deserves.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-12-09T01:49:35Z",
    "why_it_governs": "No events or data written; display only.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-09T01:49:35Z",
    "why_it_governs": "Erasure unaffected: no data path changed.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-09T01:49:35Z",
    "why_it_governs": "Understanding gate unaffected, verdict: no problem surfacing changes.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-09T01:49:35Z",
    "why_it_governs": "Guide-don't-overtake unaffected: no AI.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-09T01:49:35Z",
    "why_it_governs": "Control window unaffected, verdict: no AI is called.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-09T01:49:35Z",
    "why_it_governs": "Measurement unaffected: display only.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-12-09T01:49:35Z",
    "why_it_governs": "Checklist run; no founder decision was needed (no choice among courses).",
    "how_this_build_will_embody_it": "request."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-09T01:49:35Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-09T01:49:35Z",
    "why_it_governs": "Citations require a session read; every cited § and A is in this manifest.",
    "how_this_build_will_embody_it": "Every § and A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-09T01:49:35Z",
    "why_it_governs": "The guard test fails if any swept screen reintroduces a quoted 'check your connection/signal' sentence (it failed once on a comment).",
    "how_this_build_will_embody_it": "findings."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-09T01:49:35Z",
    "why_it_governs": "Reachable: mobile tests run in the app's npm test and CI.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-09T01:49:35Z",
    "why_it_governs": "'Verified' means the named commands with exit codes.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A35",
    "source_file": "ThinkerThinker.md",
    "line_range": "900-919",
    "read_at": "2026-12-09T01:49:35Z",
    "why_it_governs": "Named the reliance: useOnline is the only connection state the screens have; null counts as online.",
    "how_this_build_will_embody_it": "record."
  },
  {
    "id": "A39",
    "source_file": "ThinkerThinker.md",
    "line_range": "1026-1041",
    "read_at": "2026-12-09T01:49:35Z",
    "why_it_governs": "AI surface unaffected: no prompt, model input or coaching text changes; only how a failed read is worded on the phone.",
    "how_this_build_will_embody_it": "scope."
  }
]
```
