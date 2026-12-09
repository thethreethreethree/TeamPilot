---
started_at: 2026-12-09T21:14:28Z
trigger: Founder 2026-12-10 urgent full review before client demos; server audit #2 (a missing AI key fails pitches instead of deferring).
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - A missing or refused AI key makes door pitches wait instead of failing for good

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: Server: one verdict, isProviderKeyUnusable (LlmError kind auth: key unset, 401, 403), in llm/errors.ts; isProviderUnavailable includes it; the pitch worker defers on it within the same 24 h grace as an outage, without spending an attempt.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: Founder 2026-12-10 (urgent review; no poorly built product in front of clients).
- why-this-problem-exists: With the key unset or revoked, every door pitch spent its five attempts in minutes and was marked failed, and every sales dissect wrote its 14-day backoff marker; restoring the key brought none of them back.
- record-consulted: [OBSERVED] deepseek.ts throws LlmError kind 'auth' ('DEEPSEEK_API_KEY not set.') before any request; classifyStatus maps 401/403 to 'auth'. [OBSERVED] worker.ts deferred only quota, isProviderOutage (timeout/server/network) and SttUnavailableError. [OBSERVED] salesDissect.ts writes no backoff marker only for isProviderUnavailable (outage or quota).
- conflicts-with-framework: NONE.
- ambiguities: Not changed: chooseProvider's plain Error when LLM_PROVIDER is unset and no key exists (production pins LLM_PROVIDER, [ASSUMED] from health activeProvider deepseek); pitchScore scoreSession still reports a missing key as 'errored', not 'provider_down'. Past the 24 h grace a pitch spends its attempt as before.

## FOUR-LAYER
1. build-structure: one verdict in llm/errors.ts, consumed by the worker and the dissect (§2.2).
2. operational-effect: pitches recorded while the key is missing are analyzed once it is restored.
3. composition: the existing outage deferral and its bound are reused unchanged.
4. UI: the pitch stays 'processing' (the phone re-reads every 15 s, then says it is taking longer).

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-09T21:14:30Z",
    "why_it_governs": "Each finding was traced in the code before a change.",
    "how_this_build_will_embody_it": "record."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-09T21:14:30Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at and compared byte-for-byte with HEAD."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-09T21:14:30Z",
    "why_it_governs": "Outside view: what a client sees in a demo — a lost pitch, a wrong count, a page that never changes.",
    "how_this_build_will_embody_it": "why."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-09T21:14:30Z",
    "why_it_governs": "Holistic: the read layer's fixes serve every board that reads them (Breakdown, rubric screens).",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-09T21:14:30Z",
    "why_it_governs": "Rep flow: record a pitch while the key is missing; the pitch waits, and is analyzed after the key is restored.",
    "how_this_build_will_embody_it": "layers."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-09T21:14:30Z",
    "why_it_governs": "Sixth item of the urgent review: server audit #2 closed; two adjacent gaps named.",
    "how_this_build_will_embody_it": "ambiguities."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-09T21:14:30Z",
    "why_it_governs": "The AI key is external config; its absence now fails loud in the worker log and holds work rather than discarding it.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-09T21:14:30Z",
    "why_it_governs": "Ground-up: the error class and its classifier first, then each consumer.",
    "how_this_build_will_embody_it": "record."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-09T21:14:30Z",
    "why_it_governs": "One verdict (isProviderKeyUnusable) consumed by the worker and the dissect, not a re-match of the message.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-12-09T21:14:30Z",
    "why_it_governs": "No event or row semantics changed; deferral keeps the pitch's status and attempt count.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-09T21:14:30Z",
    "why_it_governs": "Erasure unaffected: no data path changed.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-09T21:14:30Z",
    "why_it_governs": "Understanding gate unaffected, verdict: no problem surfacing changes.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-09T21:14:30Z",
    "why_it_governs": "Guide-don't-overtake unaffected: no AI.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-09T21:14:30Z",
    "why_it_governs": "No AI output changed; nothing is stored while the key is missing.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-09T21:14:30Z",
    "why_it_governs": "Measurement unaffected: display only.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-12-09T21:14:30Z",
    "why_it_governs": "Checklist run; no founder decision was needed (no choice among courses).",
    "how_this_build_will_embody_it": "request."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-09T21:14:30Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-09T21:14:30Z",
    "why_it_governs": "Citations require a session read; every cited § and A is in this manifest.",
    "how_this_build_will_embody_it": "Every § and A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-09T21:14:30Z",
    "why_it_governs": "Each new test fails if the verdict or the worker branch is reverted (5 failed with the fix stashed).",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-09T21:14:30Z",
    "why_it_governs": "Reachable: the new test runs in npm run check and CI.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-09T21:14:30Z",
    "why_it_governs": "'Verified' means the named commands with exit codes.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A35",
    "source_file": "ThinkerThinker.md",
    "line_range": "900-919",
    "read_at": "2026-12-09T21:14:30Z",
    "why_it_governs": "Named the reliance: production pins LLM_PROVIDER, so the unset-provider path is not covered.",
    "how_this_build_will_embody_it": "ambiguities."
  },
  {
    "id": "A39",
    "source_file": "ThinkerThinker.md",
    "line_range": "1026-1041",
    "read_at": "2026-12-09T21:14:30Z",
    "why_it_governs": "AI surface: only the failure classification changed; no prompt or output.",
    "how_this_build_will_embody_it": "scope."
  }
]
```
