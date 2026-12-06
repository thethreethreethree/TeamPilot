---
started_at: 2026-12-06T19:04:04Z
trigger: OPEN.md 2026-11-27 gong-gaps: F11.12 search by topic share was blocked on 'no topic durations'; F10.11 (72725c0, 5 December) now stores each topic's share of the call's lines.
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - Search by how much of the call a topic took (F11.12)

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: search.ts: topicShare (whole percent 1-100, only with a topic) -> topicShareMin; sessionsWithTopic matches the latest read's topicTime share (largest matching topic; competitors and reads without topicTime don't match). Search page: the field appears once a topic is typed, says older reads have no share, and isn't sent without a topic. Tests: parser, matcher, runCallSearch, page URL.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: A23: build Gong gaps whose blocker is gone.
- why-this-problem-exists: A manager looking for calls that dwelt on pricing could only find calls where pricing came up at all; Gong lets them ask for calls where it took a real part of the conversation.
- record-consulted: intel-v2 payload.intel.topicTime: [{ topic, lines, share, ms }], share = the topic's lines / the call's lines (src/lib/coach/v5/topicTime.ts).
- conflicts-with-framework: NONE.
- ambiguities: Share is by lines, as the stored value is; the field says 'of the call's lines' rather than claiming time.

## FOUR-LAYER
1. build-structure: one optional argument on the existing topic matcher.\n2. operational-effect: topic + 20% lists only calls where the topic took a fifth of the lines.\n3. composition: saved searches, follow and export parse the same query.\n4. UI: the field appears beside the topic, with its limit said.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-06T19:04:05Z",
    "why_it_governs": "Understand first: the blocker was missing data, now stored by F10.11; the filter only reads it.",
    "how_this_build_will_embody_it": "topicTime.ts."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-06T19:04:05Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at, after started_at."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-06T19:04:05Z",
    "why_it_governs": "Outside view: 'came up' and 'was the conversation' are different questions a manager asks.",
    "how_this_build_will_embody_it": "why."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-06T19:04:05Z",
    "why_it_governs": "Holistic: one matcher, used by search, saved-search follow and export alike.",
    "how_this_build_will_embody_it": "tests."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-06T19:04:05Z",
    "why_it_governs": "Traced: type a topic -> share field appears -> results narrow; clearing the topic drops the share.",
    "how_this_build_will_embody_it": "page test."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-06T19:04:05Z",
    "why_it_governs": "Thought first about older calls: they have no share, so they can't match, and the field says so.",
    "how_this_build_will_embody_it": "UI."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-06T19:04:05Z",
    "why_it_governs": "No outside setting: app code only.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-06T19:04:05Z",
    "why_it_governs": "Follows the 2026-12-06 ground-up audit; closes a Gong gap whose blocker was lifted.",
    "how_this_build_will_embody_it": "docs/audits/2026-12-06-gap-status.md."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-06T19:04:05Z",
    "why_it_governs": "The share is computed once by the intel read (topicTime); search consumes the stored value.",
    "how_this_build_will_embody_it": "search.ts."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-12-06T19:04:05Z",
    "why_it_governs": "Append-only kept, verdict: read-only.",
    "how_this_build_will_embody_it": "diff."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-06T19:04:05Z",
    "why_it_governs": "Erasure unaffected, verdict: no new stored data.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-06T19:04:05Z",
    "why_it_governs": "No problem surfaced by the System.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-06T19:04:05Z",
    "why_it_governs": "Nothing decided for the person: an optional filter.",
    "how_this_build_will_embody_it": "UI."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-06T19:04:05Z",
    "why_it_governs": "Honest surface: the unit is called lines, and older calls' absence is said.",
    "how_this_build_will_embody_it": "UI."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-06T19:04:05Z",
    "why_it_governs": "Measurement unaffected, verdict: a search filter; no metric changes.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-12-06T19:04:05Z",
    "why_it_governs": "Checklist run; no founder decision needed: a Gong row whose blocker was lifted.",
    "how_this_build_will_embody_it": "OPEN.md."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-06T19:04:05Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-06T19:04:05Z",
    "why_it_governs": "Citations require a session read.",
    "how_this_build_will_embody_it": "Every § and A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-06T19:04:05Z",
    "why_it_governs": "The rule fails a test when removed: 5 of 5 mutants.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-06T19:04:05Z",
    "why_it_governs": "Reachable, verdict: Remote Sales → Search, the topic field.",
    "how_this_build_will_embody_it": "search/page.tsx."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-06T19:04:05Z",
    "why_it_governs": "'Verified' means npm run check, named.",
    "how_this_build_will_embody_it": "Ran npm run check before commit."
  },
  {
    "id": "A35",
    "source_file": "ThinkerThinker.md",
    "line_range": "900-919",
    "read_at": "2026-12-06T19:04:05Z",
    "why_it_governs": "Named the reliance: intel-v2's share is lines over the call's lines.",
    "how_this_build_will_embody_it": "topicTime.ts."
  },
  {
    "id": "A39",
    "source_file": "ThinkerThinker.md",
    "line_range": "1026-1041",
    "read_at": "2026-12-06T19:04:05Z",
    "why_it_governs": "Not an AI surface change, verdict: reads a stored AI result; no new model call.",
    "how_this_build_will_embody_it": "None."
  }
]
```
