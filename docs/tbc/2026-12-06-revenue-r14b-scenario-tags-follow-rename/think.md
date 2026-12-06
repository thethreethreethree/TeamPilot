---
started_at: 2026-12-06T08:38:01Z
trigger: R14 follow-up: practice scenarios tagged to a stage (0310) are keyed by name and did not follow a rename.
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - Practice scenarios tagged to a stage follow that stage's rename

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: Migration 0447: training_scenario_stages_current gains stage_label_now (0446 rss_stage_label_now from the list current when the tag was set) and stage_key_now (0310 key of that), at the end. stage-practice matches on stage_key_now. Manager GET shows stage_label_now, one per scenario and stage; PUT untag also switches off every current tag that is now that stage (old-named tags). Tests: practice +1, manager +2, fixtures updated.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: A23: close PARTIAL rows that need no founder decision.
- why-this-problem-exists: Since 0446 a deal shows its stage by today's name, so a scenario tagged 'Discovery' stopped matching deals at the renamed 'Qualify': reps lost the practice, and the manager could not untag it under the new name.
- record-consulted: 0310 stores stage_label and stage_key; the practice route matched stage_key to the deal's stage_label key; 0446 resolved the deal side only. Probe as a signed-in user on made-up rows (rolled back): tag 'Discovery' reads stage_label_now 'Qualify', key 'qualify' after the rename [OBSERVED].
- conflicts-with-framework: NONE.
- ambiguities: Tags are not rewritten (§3.1); the view resolves. Untagging writes an off event for each matching raw name, so the history shows both [INFERRED: honest and append-only].

## FOUR-LAYER
1. build-structure: the tag view consumes 0446's resolver; no second rule.
2. operational-effect: after a rename the tagged scenario still shows on deals at that stage (probe + route test).
3. composition: tagging, untagging, the stage choices list and self-started practice unchanged otherwise.
4. UI: unchanged; tags show by the current name.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-06T08:38:02Z",
    "why_it_governs": "Understand first: read 0310's tag table, view and both routes; the deal side was resolved in 0446, the tag side was not.",
    "how_this_build_will_embody_it": "0310, routes."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-06T08:38:02Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at, after started_at."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-06T08:38:02Z",
    "why_it_governs": "Outside view: a manager who renamed a stage expects its practice to stay with it, not silently vanish from reps' deals.",
    "how_this_build_will_embody_it": "why."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-06T08:38:02Z",
    "why_it_governs": "Holistic: view gains two trailing columns; existing readers keep their columns; both routes moved to the resolved ones.",
    "how_this_build_will_embody_it": "route tests."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-06T08:38:02Z",
    "why_it_governs": "Traced: rename stage -> rep opens a deal at the stage -> tagged practice still offered -> manager untags under the new name -> it goes.",
    "how_this_build_will_embody_it": "tests, probe."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-06T08:38:02Z",
    "why_it_governs": "Thought first about untagging: without switching off old-named tags the tag would be unremovable; covered.",
    "how_this_build_will_embody_it": "manager test."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-06T08:38:02Z",
    "why_it_governs": "No outside setting: database and app code only.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-06T08:38:02Z",
    "why_it_governs": "Not an audit build: a data-layer fix resting on the append-only stage list.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-06T08:38:02Z",
    "why_it_governs": "The tag view consumes 0446's resolver; nothing re-derives which stage a name means.",
    "how_this_build_will_embody_it": "0447."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-12-06T08:38:02Z",
    "why_it_governs": "Tag events stay append-only; untag appends off events.",
    "how_this_build_will_embody_it": "0447."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-06T08:38:02Z",
    "why_it_governs": "Stage names and ids are company settings, not customer data; erasure unaffected.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-06T08:38:02Z",
    "why_it_governs": "No problem surfaced by the System.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-06T08:38:02Z",
    "why_it_governs": "Nothing decided for the person: the manager's rename is applied as they meant it.",
    "how_this_build_will_embody_it": "UI."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-06T08:38:02Z",
    "why_it_governs": "Honest: tags show the stage's real current name; an old-named tag is never silently kept on.",
    "how_this_build_will_embody_it": "manager test."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-06T08:38:02Z",
    "why_it_governs": "Measurement unaffected, verdict: practice matching is not a hard metric; no counts change.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-12-06T08:38:02Z",
    "why_it_governs": "Checklist run; no founder decision needed: an engineering refactor of an existing row.",
    "how_this_build_will_embody_it": "Same scope pattern."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-06T08:38:02Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-06T08:38:02Z",
    "why_it_governs": "Citations require a session read.",
    "how_this_build_will_embody_it": "Every § and A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-06T08:38:02Z",
    "why_it_governs": "Each rule fails a test when removed: 6 of 6.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-06T08:38:02Z",
    "why_it_governs": "Reachable: a deal's stage practice and the manager's scenario stage tags.",
    "how_this_build_will_embody_it": "routes."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-06T08:38:02Z",
    "why_it_governs": "'Verified' means npm run check, named.",
    "how_this_build_will_embody_it": "Ran npm run check before commit."
  },
  {
    "id": "A35",
    "source_file": "ThinkerThinker.md",
    "line_range": "900-919",
    "read_at": "2026-12-06T08:38:02Z",
    "why_it_governs": "Named the reliance: 0446's list history (created_at order) decides what an old tag meant.",
    "how_this_build_will_embody_it": "0446."
  },
  {
    "id": "A39",
    "source_file": "ThinkerThinker.md",
    "line_range": "1026-1041",
    "read_at": "2026-12-06T08:38:02Z",
    "why_it_governs": "Not an AI surface change, verdict: no model call is involved in stage tags.",
    "how_this_build_will_embody_it": "None."
  }
]
```
