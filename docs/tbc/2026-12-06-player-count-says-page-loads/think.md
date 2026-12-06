---
started_at: 2026-12-06T18:47:31Z
trigger: OPEN.md rss-p10b review: a player's 'opened N times' counts loads of the page it sits in, not plays.
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - A player's count says page loads, not plays

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: ShareWithCustomer: a player link's count reads 'loaded N times (page loads, not plays)'; a link keeps 'opened N times'. Test +1 (render).
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: A23: close open residuals that need no founder decision.
- why-this-problem-exists: A rep reading 'opened 3 times' on a player would think the customer played it three times, when the wiki page around it merely loaded three times.
- record-consulted: /api/share counts an open on each POST from the page's own script, except a refresh; a player page posts on every load (src/app/api/share/route.ts).
- conflicts-with-framework: NONE.
- ambiguities: Counting plays needs a new public endpoint; not built while customer sharing is off (D11).

## FOUR-LAYER
1. build-structure: one label, by link kind.\n2. operational-effect: the count says what it counts.\n3. composition: links unchanged.\n4. UI: same line, plainer words.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-06T18:47:32Z",
    "why_it_governs": "Understand first: the count is right for what it counts; the word claimed plays.",
    "how_this_build_will_embody_it": "share route."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-06T18:47:32Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at, after started_at."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-06T18:47:32Z",
    "why_it_governs": "Outside view: 'opened' beside a player reads as listens.",
    "how_this_build_will_embody_it": "why."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-06T18:47:32Z",
    "why_it_governs": "Holistic: only the label for player links changes; links and counting unchanged.",
    "how_this_build_will_embody_it": "test."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-06T18:47:32Z",
    "why_it_governs": "Traced: rep makes a player -> embeds it -> reads the count beside it.",
    "how_this_build_will_embody_it": "render test."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-06T18:47:32Z",
    "why_it_governs": "Thought first about bots on links: views are counted by the page's script, so previews that run none aren't counted; links keep 'opened'.",
    "how_this_build_will_embody_it": "share route."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-06T18:47:32Z",
    "why_it_governs": "No outside setting; sharing stays off until D11 (EXTERNAL_SHARING_ENABLED).",
    "how_this_build_will_embody_it": "shareLinks.ts."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-06T18:47:32Z",
    "why_it_governs": "Follows the 2026-12-06 ground-up audit; closes an open residual from the record.",
    "how_this_build_will_embody_it": "docs/audits/2026-12-06-ground-up-audit-since-11-30.md."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-06T18:47:32Z",
    "why_it_governs": "Kind is decided once (the link's stored kind); the label branches on it.",
    "how_this_build_will_embody_it": "ShareWithCustomer.tsx."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-12-06T18:47:32Z",
    "why_it_governs": "Append-only kept, verdict: no data change.",
    "how_this_build_will_embody_it": "diff."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-06T18:47:32Z",
    "why_it_governs": "Erasure unaffected, verdict: views store when, nothing about who.",
    "how_this_build_will_embody_it": "0399."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-06T18:47:32Z",
    "why_it_governs": "No problem surfaced by the System.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-06T18:47:32Z",
    "why_it_governs": "Nothing decided for the person: wording only.",
    "how_this_build_will_embody_it": "UI."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-06T18:47:32Z",
    "why_it_governs": "Honest surface: the number is called what it is.",
    "how_this_build_will_embody_it": "test."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-06T18:47:32Z",
    "why_it_governs": "Measurement unaffected, verdict: the count is unchanged, only named correctly.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-12-06T18:47:32Z",
    "why_it_governs": "Checklist run; no founder decision needed: a wording defect.",
    "how_this_build_will_embody_it": "OPEN.md."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-06T18:47:32Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-06T18:47:32Z",
    "why_it_governs": "Citations require a session read.",
    "how_this_build_will_embody_it": "Every § and A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-06T18:47:32Z",
    "why_it_governs": "The rule fails a test when removed: 1 of 1 mutant.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-06T18:47:32Z",
    "why_it_governs": "Reachable, verdict: a call page's Share with customer panel (when sharing is on).",
    "how_this_build_will_embody_it": "ShareWithCustomer.tsx."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-06T18:47:32Z",
    "why_it_governs": "'Verified' means npm run check, named.",
    "how_this_build_will_embody_it": "Ran npm run check before commit."
  },
  {
    "id": "A35",
    "source_file": "ThinkerThinker.md",
    "line_range": "900-919",
    "read_at": "2026-12-06T18:47:32Z",
    "why_it_governs": "Named the reliance: views are posted by the page's own script, so the count follows page loads.",
    "how_this_build_will_embody_it": "share route."
  },
  {
    "id": "A39",
    "source_file": "ThinkerThinker.md",
    "line_range": "1026-1041",
    "read_at": "2026-12-06T18:47:32Z",
    "why_it_governs": "Not an AI surface change, verdict: no model call.",
    "how_this_build_will_embody_it": "None."
  }
]
```
