---
started_at: 2026-12-06T10:02:54Z
trigger: A23 audit: code review of this session's later builds (43f67c1..d7b5660).
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - Review fixes: stage checks and ids, current brief, duplicate to-dos, tag grouping, small reads

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: 0448: stall_days check restored, stage ids up to 80, tag view grouped by stage. withNewStageIds (new stage takes its name's key when free). currentDealBrief shared by the brief GET and the steps route; steps GET for a pre-check; DealBrief checks a step before making a to-do; brief POST always reads decisions. WarningSince keyed by deal. Ask validates before reading a record. Audit record in docs/audits/2026-12-06-gap-status.md.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: A23: close PARTIAL rows that need no founder decision.
- why-this-problem-exists: The review found a dropped database check (my 0446 regression), a list that could become unsavable, deals written before any list falling out on rename, a refusal loop on brief steps, duplicate to-dos across tabs, and a tag that a new same-named stage could replace.
- record-consulted: 0372 held the stall_days term 0446 dropped; dealBriefRun returns a stored brief by basis while the steps route required the highest id; 0310 groups tags by name key. Production: no stage list, 4 stage events [OBSERVED]. Each finding was checked against the code; one (to-do failure message) was not a defect.
- conflicts-with-framework: NONE.
- ambiguities: Two simultaneous clicks in two tabs can still both create a to-do (the check and the create are separate requests) [INFERRED: narrow; the decision insert then refuses the second, and the panel says so]. The UTC-day nit is left with its reason.

## FOUR-LAYER
1. build-structure: one rule each for the current brief (currentDealBrief) and a new stage's id (withNewStageIds); the database check is whole again.\n2. operational-effect: probe (rolled back): bad stall limits refused, 65-character legacy ids save, a pre-list deal follows a rename, tags on a renamed stage and a new same-named stage stay separate.\n3. composition: brief panel and step decisions agree; tags, practice and the stage editor keep working.\n4. UI: a step added elsewhere says so instead of making a second to-do.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-06T10:02:55Z",
    "why_it_governs": "Understand first: each review finding was checked against the code before acting; one was not a defect and was not changed.",
    "how_this_build_will_embody_it": "audit table row 10."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-06T10:02:55Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at, after started_at."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-06T10:02:55Z",
    "why_it_governs": "Outside view: an independent review read the code without my reasoning; it found my own regression in 0446.",
    "how_this_build_will_embody_it": "audit table."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-06T10:02:55Z",
    "why_it_governs": "Holistic: the current-brief rule now serves both routes; the tag view and the PUT changed together so untagging cannot hit a new same-named stage.",
    "how_this_build_will_embody_it": "tests, probe."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-06T10:02:55Z",
    "why_it_governs": "Traced: unlink a call -> brief returns to the earlier set -> decisions record on it; second tab -> Add -> told it's already a to-do.",
    "how_this_build_will_embody_it": "render and route tests."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-06T10:02:55Z",
    "why_it_governs": "Thought first about how the 0447 untag rows interact with stage grouping and removed them, since they would now switch off a new stage's tag.",
    "how_this_build_will_embody_it": "0448 header."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-06T10:02:55Z",
    "why_it_governs": "No outside setting: database and app code only.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-06T10:02:55Z",
    "why_it_governs": "Audit build: a review of this session's work, findings recorded with severity and state in the audit file.",
    "how_this_build_will_embody_it": "docs/audits/2026-12-06-gap-status.md."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-06T10:02:55Z",
    "why_it_governs": "Two decisions made single-source: currentDealBrief and withNewStageIds; the database check is the one rule for a valid list again.",
    "how_this_build_will_embody_it": "dealDryRun.ts, stageIds.ts, 0448."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-12-06T10:02:55Z",
    "why_it_governs": "Append-only kept: lists and tags are new rows; nothing rewritten.",
    "how_this_build_will_embody_it": "0448."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-06T10:02:55Z",
    "why_it_governs": "Stage names and ids are company settings, not customer data; erasure unaffected.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-06T10:02:55Z",
    "why_it_governs": "No problem surfaced by the System.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-06T10:02:55Z",
    "why_it_governs": "Nothing decided for the person: the manager's rename is applied as they meant it.",
    "how_this_build_will_embody_it": "UI."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-06T10:02:55Z",
    "why_it_governs": "Honest state: a step decided elsewhere is said, not overwritten; a failed check says it couldn't check.",
    "how_this_build_will_embody_it": "DealBrief.tsx."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-06T10:02:55Z",
    "why_it_governs": "Measurement unaffected, verdict: stall limits are validated again, so the stalled-deal signal rests on sane numbers.",
    "how_this_build_will_embody_it": "probe."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-12-06T10:02:55Z",
    "why_it_governs": "Checklist run; no founder decision needed: an engineering refactor of an existing row.",
    "how_this_build_will_embody_it": "Same scope pattern."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-06T10:02:55Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-06T10:02:55Z",
    "why_it_governs": "Citations require a session read.",
    "how_this_build_will_embody_it": "Every § and A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-06T10:02:55Z",
    "why_it_governs": "Each fix fails a test when removed: 9 of 9.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-06T10:02:55Z",
    "why_it_governs": "Reachable: deal brief steps, the stage editor, deal warnings, Ask, scenario stage tags.",
    "how_this_build_will_embody_it": "routes."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-06T10:02:55Z",
    "why_it_governs": "'Verified' means npm run check, named.",
    "how_this_build_will_embody_it": "Ran npm run check before commit."
  },
  {
    "id": "A35",
    "source_file": "ThinkerThinker.md",
    "line_range": "900-919",
    "read_at": "2026-12-06T10:02:55Z",
    "why_it_governs": "Named the reliance: the step pre-check narrows but does not remove the two-tab race; the decision insert is the last guard.",
    "how_this_build_will_embody_it": "ambiguities."
  },
  {
    "id": "A39",
    "source_file": "ThinkerThinker.md",
    "line_range": "1026-1041",
    "read_at": "2026-12-06T10:02:55Z",
    "why_it_governs": "Not an AI surface change, verdict: Ask's prompt is unchanged; only the order of checks before it moved.",
    "how_this_build_will_embody_it": "ask/route.ts."
  }
]
```
