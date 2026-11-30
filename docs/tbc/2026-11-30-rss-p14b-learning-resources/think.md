---
started_at: 2026-11-30T02:30:00Z
trigger: Founder picker "Coaching gaps (Recommended)" (RSS plan Phase 14b; Gong F15.16) + the 14a review findings.
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - Learning resources on a low score; 14a review fixes

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: 0416 element_resources; elementResources.ts; /api/coach/remote/element-resources; LowScoreResources under the score; ElementResourceManager on Training; 0417; coaching-metrics request call types; uniqueById in loadCoachingEvents.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: show resources on the call page when a call scores low on an element (F15.16).
- why-this-problem-exists: the rubric is in code with no per-company scorecard table, and nothing linked an element to content.
- record-consulted: rubricRemote.ts, readPitchScore.ts (PitchElementRow), PitchScorePanel, courses.ts cleanLink, 0359, gong-teardown F15.16, the 14a review.
- conflicts-with-framework: NONE.
- ambiguities: "low" = the call missed the element or only partly hit it; there is no per-element threshold on one call.

## FOUR-LAYER
1. build-structure: one append-only table keyed by element; pure derivation.
2. operational-effect: a low element shows its links.
3. synergetic-comp: under the grade the rep is reading; links may point to a course or library item in the app.
4. surface: a "To work on" card; a small editor on Training.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-11-30T02:31:00Z",
    "why_it_governs": "Understand first: a low grade told the rep what they missed but not where to learn it; courses existed (0355) but nothing tied an element to content.",
    "how_this_build_will_embody_it": "A resource is keyed to an element of the rubric the call was scored with."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-11-30T02:31:00Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at, after started_at."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-11-30T02:31:00Z",
    "why_it_governs": "Outside view: the 14a review read that batch as someone else's work and found the call-type filter leaking into requests.",
    "how_this_build_will_embody_it": "Its three findings fixed here."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-11-30T02:31:00Z",
    "why_it_governs": "Holistic: score visibility (0401) decides who sees a grade; a card that read grades itself could leak a hidden one.",
    "how_this_build_will_embody_it": "The card is built from the score already on screen."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-11-30T02:31:00Z",
    "why_it_governs": "Four layers: an append-only table; the card appears on a low call; it sits under the score where the rep reads the grade; managers edit on Training beside courses.",
    "how_this_build_will_embody_it": "LowScoreResources in PitchScorePanel; ElementResourceManager on Training."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-11-30T02:31:00Z",
    "why_it_governs": "Proactive: the review of 14a found requests of the other call type counted under a call-type filter, and a policy that let a live call be marked.",
    "how_this_build_will_embody_it": "Context lookup for outside requests; 0417 policy; ids de-duplicated after paged reads."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-11-30T02:31:00Z",
    "why_it_governs": "External config: the features need only migrations 0416 and 0417, applied and probed live before the commit; no dashboard, env or webhook setting.",
    "how_this_build_will_embody_it": "db:apply + probe."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-11-30T02:31:00Z",
    "why_it_governs": "The gap scan (ground-up audit layer) named F15.16 PARTIAL.",
    "how_this_build_will_embody_it": "Row moves to built."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-11-30T02:31:00Z",
    "why_it_governs": "Single source: which resources stand is decided once (currentResources), and the link rule is written once in code mirroring 0416's check.",
    "how_this_build_will_embody_it": "cleanResourceUrl mirrors the CHECK; both tested/probed."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-11-30T02:31:00Z",
    "why_it_governs": "Append-only: adding and removing are rows; update/delete do nothing, proven live.",
    "how_this_build_will_embody_it": "Probe."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-11-30T02:31:00Z",
    "why_it_governs": "Erasure: resources hold a manager's title and a link, not call words or customer details, and aren't keyed to a call.",
    "how_this_build_will_embody_it": "No call key; nothing for erasure to reach."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-11-30T02:31:00Z",
    "why_it_governs": "No problem is surfaced to users.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-11-30T02:31:00Z",
    "why_it_governs": "Guide, don't overtake: the manager picks what to attach; nothing is chosen by the system.",
    "how_this_build_will_embody_it": "Manager-written only."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-11-30T02:31:00Z",
    "why_it_governs": "No claim the system can't back: a grade the viewer can't see produces no card.",
    "how_this_build_will_embody_it": "Card from the visible score only."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-11-30T02:31:00Z",
    "why_it_governs": "Measurement: the coaching metrics' call-type filter now narrows every number, so a phone-only view isn't mixed with video requests.",
    "how_this_build_will_embody_it": "Review fix with its test."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-11-30T02:31:00Z",
    "why_it_governs": "Checklist: built from the founder's 'Coaching gaps' pick, planned in Phase 14.",
    "how_this_build_will_embody_it": "07-BUILD-ORDER 14b."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-11-30T02:31:00Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-11-30T02:31:00Z",
    "why_it_governs": "Citations require a session read.",
    "how_this_build_will_embody_it": "Every §/A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-11-30T02:31:00Z",
    "why_it_governs": "A lesson sits in a gate: 'finished phone/video call' moved from the route into the policy.",
    "how_this_build_will_embody_it": "0417."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-11-30T02:31:00Z",
    "why_it_governs": "Schema-complete is not built: the card is on the call page and the editor on Training.",
    "how_this_build_will_embody_it": "Both mounted."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-11-30T02:31:00Z",
    "why_it_governs": "Verified means the canonical command ran.",
    "how_this_build_will_embody_it": "npm run check, exit code read, before the commit."
  }
]
```
