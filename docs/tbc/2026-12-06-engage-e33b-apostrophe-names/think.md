---
started_at: 2026-12-06T05:45:57Z
trigger: Probe of E33's matcher on real-world name shapes: 'O'Brien' said on a call never matched a contact saved as 'OBrien' (the apostrophe became a space).
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - Speaker names match across an apostrophe

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: speakerMatch.ts norm: apostrophes (' ’ ʼ) are dropped before other punctuation becomes a space. speakerMatch.test +1.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: A23: verify shipped work on realistic inputs.
- why-this-problem-exists: Irish, French and Italian surnames are commonly saved without the apostrophe in CRMs; the suggestion silently never appeared for them.
- record-consulted: E33 (dbf4b32) normalizes case, accents, punctuation and spaces; the probe showed curly vs straight apostrophes, hyphens and accents already match.
- conflicts-with-framework: NONE.
- ambiguities: 'O Brien' (with a space) now differs from 'O'Brien'; rarer than 'OBrien' [INFERRED].

## FOUR-LAYER
1. build-structure: one line in a pure function.
2. operational-effect: O'Brien = O’Brien = OBrien; Lee-Smith = Lee Smith still.
3. composition: only the contact suggestion uses this matcher.
4. UI: unchanged.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-06T05:46:24Z",
    "why_it_governs": "Understand first: probed four name shapes against the shipped matcher before changing it, so only the failing case changes.",
    "how_this_build_will_embody_it": "probe."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-06T05:46:24Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at, after started_at."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-06T05:46:24Z",
    "why_it_governs": "Outside view: a rep whose customer has an apostrophe in their name sees the feature simply not work, with no reason given.",
    "how_this_build_will_embody_it": "why."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-06T05:46:24Z",
    "why_it_governs": "Holistic: matchSpeaker has one caller, the contacts suggestion; nothing else normalizes through it.",
    "how_this_build_will_embody_it": "grep."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-06T05:46:24Z",
    "why_it_governs": "Traced: customer named Sean O'Brien on the call page -> the With line asks about the saved Sean OBrien.",
    "how_this_build_will_embody_it": "test."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-06T05:46:24Z",
    "why_it_governs": "Found by testing shipped work on realistic inputs rather than the examples it was built with.",
    "how_this_build_will_embody_it": "trigger."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-06T05:46:24Z",
    "why_it_governs": "No outside setting: a pure function, so nothing depends on a dashboard or env value.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-06T05:46:24Z",
    "why_it_governs": "Ground-up: schema, library, routes, screens.",
    "how_this_build_will_embody_it": "Order of the build."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-06T05:46:24Z",
    "why_it_governs": "One normalizer for both sides of the comparison, so the said name and the saved name can't drift apart.",
    "how_this_build_will_embody_it": "speakerMatch.ts."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-12-06T05:46:24Z",
    "why_it_governs": "Pure function: nothing is written or edited.",
    "how_this_build_will_embody_it": "speakerMatch.ts."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-06T05:46:24Z",
    "why_it_governs": "Nothing stored, so erasure has nothing new to cover.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-06T05:46:24Z",
    "why_it_governs": "No problem surfaced by the System.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-06T05:46:24Z",
    "why_it_governs": "Still only a question the rep answers; a better match asks more often, never links on its own.",
    "how_this_build_will_embody_it": "CallContacts."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-06T05:46:24Z",
    "why_it_governs": "Ambiguity still means no suggestion; the change only widens exact-name equality.",
    "how_this_build_will_embody_it": "refused tests unchanged."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-06T05:46:24Z",
    "why_it_governs": "No metric changes: a suggestion feeds no score or report.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-12-06T05:46:24Z",
    "why_it_governs": "Checklist run; no founder decision needed.",
    "how_this_build_will_embody_it": "Same scope pattern."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-06T05:46:24Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-06T05:46:24Z",
    "why_it_governs": "Citations require a session read.",
    "how_this_build_will_embody_it": "Every § and A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-06T05:46:24Z",
    "why_it_governs": "Each rule fails a test when removed (mutations).",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-06T05:46:24Z",
    "why_it_governs": "Reachable: every call page with a named customer and an account.",
    "how_this_build_will_embody_it": "CallContacts."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-06T05:46:24Z",
    "why_it_governs": "'Verified' means npm run check, named.",
    "how_this_build_will_embody_it": "Ran npm run check before commit."
  },
  {
    "id": "A35",
    "source_file": "ThinkerThinker.md",
    "line_range": "900-919",
    "read_at": "2026-12-06T05:46:24Z",
    "why_it_governs": "Named the reliance: NFKD normalization runs first, so curly and straight apostrophes reach the same rule.",
    "how_this_build_will_embody_it": "speakerMatch.ts."
  },
  {
    "id": "A39",
    "source_file": "ThinkerThinker.md",
    "line_range": "1026-1041",
    "read_at": "2026-12-06T05:46:24Z",
    "why_it_governs": "Not an AI surface: a deterministic string match; no model involved.",
    "how_this_build_will_embody_it": "speakerMatch.ts."
  }
]
```
