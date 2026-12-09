---
started_at: 2026-12-09T02:10:43Z
trigger: Residual R1-lib-connection-wording from 2026-12-09-no-unchecked-connection-blame, under the founder's 2026-12-09 'make sure it is fully operational'.
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - Sign-in and chat stop blaming the connection without checking it

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: Phone only: signInMessage takes the screen's online reading and names the connection only when the phone says it is offline; sign-in.tsx passes useOnline(); the chat pin and close-topic fallbacks say what is known (the request did not reach the server). Tests extended.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: Founder 2026-12-09 (fully operational).
- why-this-problem-exists: The two helpers were the last places a rep was told to check a signal the app never checked; on a good connection that sends them looking for bars instead of retrying or telling a manager.
- record-consulted: sign-in-message.ts:73 'Could not sign you in. Check your connection and try again ...'; chat-api.ts:629 'Check your signal'; chat-api.ts:659 'Check your connection'.
- conflicts-with-framework: NONE.
- ambiguities: auth-context.tsx also calls signInMessage without a connection reading; it gets the neutral sentence, which asserts no cause.

## FOUR-LAYER
1. build-structure: the sign-in sentence follows reach-failure's rule (null = online).
2. operational-effect: an offline phone is told so; an online one is told to retry and whom to tell.
3. composition: sign-in, chat and the data screens now say the same kind of thing.
4. UI: wording only.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-09T02:10:44Z",
    "why_it_governs": "Read each helper and its callers before changing the sentence.",
    "how_this_build_will_embody_it": "record."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-09T02:10:44Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at and compared byte-for-byte with HEAD."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-09T02:10:44Z",
    "why_it_governs": "Outside view: a rep on good Wi-Fi told to check their signal goes looking for bars that will not help.",
    "how_this_build_will_embody_it": "why."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-09T02:10:44Z",
    "why_it_governs": "Holistic: the shared reach-failure rule was reused, not a new one; four peer helpers with the same raw-message shape were found and fixed.",
    "how_this_build_will_embody_it": "record."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-09T02:10:44Z",
    "why_it_governs": "Rep flow: open a call, metrics or set a goal with a bad connection, read a sentence that says what is known.",
    "how_this_build_will_embody_it": "layers."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-09T02:10:44Z",
    "why_it_governs": "Closed the residual the previous build recorded; searched the auth context too.",
    "how_this_build_will_embody_it": "ambiguities."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-09T02:10:44Z",
    "why_it_governs": "No external config involved; the simulator network fault is host environment, recorded.",
    "how_this_build_will_embody_it": "ambiguities."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-09T02:10:44Z",
    "why_it_governs": "Ground-up: the shared rule first (reach-failure.ts), then each screen that bypassed it.",
    "how_this_build_will_embody_it": "record."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-09T02:10:44Z",
    "why_it_governs": "One verdict: screens consume reachError/humanError instead of each re-deciding what sentence an error deserves.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-12-09T02:10:44Z",
    "why_it_governs": "No events or data written; display only.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-09T02:10:44Z",
    "why_it_governs": "Erasure unaffected: no data path changed.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-09T02:10:44Z",
    "why_it_governs": "Understanding gate unaffected, verdict: no problem surfacing changes.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-09T02:10:44Z",
    "why_it_governs": "Guide-don't-overtake unaffected: no AI.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-09T02:10:44Z",
    "why_it_governs": "Control window unaffected, verdict: no AI is called.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-09T02:10:44Z",
    "why_it_governs": "Measurement unaffected: display only.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-12-09T02:10:44Z",
    "why_it_governs": "Checklist run; no founder decision was needed (no choice among courses).",
    "how_this_build_will_embody_it": "request."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-09T02:10:44Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-09T02:10:44Z",
    "why_it_governs": "Citations require a session read; every cited § and A is in this manifest.",
    "how_this_build_will_embody_it": "Every § and A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-09T02:10:44Z",
    "why_it_governs": "The guard test fails if any swept screen reintroduces a quoted 'check your connection/signal' sentence (it failed once on a comment).",
    "how_this_build_will_embody_it": "findings."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-09T02:10:44Z",
    "why_it_governs": "Reachable: mobile tests run in the app's npm test and CI.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-09T02:10:44Z",
    "why_it_governs": "'Verified' means the named commands with exit codes.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A35",
    "source_file": "ThinkerThinker.md",
    "line_range": "900-919",
    "read_at": "2026-12-09T02:10:44Z",
    "why_it_governs": "Named the reliance: useOnline is the only connection state the screens have; null counts as online.",
    "how_this_build_will_embody_it": "record."
  },
  {
    "id": "A39",
    "source_file": "ThinkerThinker.md",
    "line_range": "1026-1041",
    "read_at": "2026-12-09T02:10:44Z",
    "why_it_governs": "AI surface unaffected: no prompt, model input or coaching text changes; only how a failed read is worded on the phone.",
    "how_this_build_will_embody_it": "scope."
  }
]
```
