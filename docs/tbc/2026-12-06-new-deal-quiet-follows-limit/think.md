---
started_at: 2026-12-06T12:47:54Z
trigger: OPEN.md 2026-11-30 gap-scan review: a new deal with no call counts as gone quiet after a fixed 14 days, whatever the company's limit.
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - A deal never called goes quiet at the company's own limit

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: dealRisk: a deal with no contact is measured from createdAt against limits.quietDays; NEW_GRACE_DAYS removed. Engage agent texts and the gone-quiet template say the rule. dealRisk test rewritten +1 (company limits 7 and 60); Engage render text updated.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: A23: close open residuals that need no founder decision.
- why-this-problem-exists: The fixed 14 days ignored the company's setting (a 7-day company waited 14; a 60-day one was told at 14), and the warning then read 'No call or reply in 21+ days' of a deal 15 days old: a false sentence on the board.
- record-consulted: NEW_GRACE_DAYS was this build's own default (75cb069, 2026-11-23), not a founder decision. Production: 3 open deals, 2 never called, 0 between 14 and 21 days old, so no warning changes today [OBSERVED, read-only].
- conflicts-with-framework: NONE.
- ambiguities: A brand-new deal now waits the full limit (21 days by default) before 'gone quiet'; 'No next call booked' still flags it from day one.

## FOUR-LAYER
1. build-structure: one rule instead of two; a constant removed.\n2. operational-effect: the warning fires at the company's limit and its words are true.\n3. composition: board, panel, Ask, nightly record and gone-quiet agents all consume dealRisk.\n4. UI: agent descriptions say the rule.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-06T12:47:55Z",
    "why_it_governs": "Understand first: two thresholds for one warning whose words name only one of them.",
    "how_this_build_will_embody_it": "dealRisk.ts, riskWords."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-06T12:47:55Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at, after started_at."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-06T12:47:55Z",
    "why_it_governs": "Outside view: a manager who set 7 days, or read '21+ days' on a 15-day-old deal, would stop trusting the warning.",
    "how_this_build_will_embody_it": "why."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-06T12:47:55Z",
    "why_it_governs": "Holistic: all consumers take dealRisk's verdict; only never-called deals' timing changes.",
    "how_this_build_will_embody_it": "grep gone_quiet."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-06T12:47:55Z",
    "why_it_governs": "Traced: company sets limit -> board warning -> nightly agent fires on the same day.",
    "how_this_build_will_embody_it": "daily.ts."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-06T12:47:55Z",
    "why_it_governs": "Thought first: the words were false under the old rule too; one limit makes them true.",
    "how_this_build_will_embody_it": "riskWords."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-06T12:47:55Z",
    "why_it_governs": "No outside setting: database and app code only.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-06T12:47:55Z",
    "why_it_governs": "Follows the 2026-12-06 ground-up audit; this closes a gap found by its sweep.",
    "how_this_build_will_embody_it": "docs/audits/2026-12-06-ground-up-audit-since-11-30.md."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-06T12:47:55Z",
    "why_it_governs": "One rule decides gone quiet (dealRisk); the agents, snapshots and Ask consume it.",
    "how_this_build_will_embody_it": "daily.ts:85."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-12-06T12:47:55Z",
    "why_it_governs": "Append-only untouched, verdict: past snapshots keep what they recorded; new nights record the new verdict.",
    "how_this_build_will_embody_it": "daily.ts."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-06T12:47:55Z",
    "why_it_governs": "Erasure unaffected, verdict: no new stored data; team ids are query parameters only.",
    "how_this_build_will_embody_it": "routes."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-06T12:47:55Z",
    "why_it_governs": "No problem surfaced by the System.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-06T12:47:55Z",
    "why_it_governs": "Nothing decided for the person: the manager's rename is applied as they meant it.",
    "how_this_build_will_embody_it": "UI."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-06T12:47:55Z",
    "why_it_governs": "Honest surface: no warning claims a silence longer than the deal has existed.",
    "how_this_build_will_embody_it": "test."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-06T12:47:55Z",
    "why_it_governs": "Measurement noted, verdict: the warning counts in drivers shift for never-called deals 14-21 days old; production has 0 such deals today.",
    "how_this_build_will_embody_it": "probe."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-12-06T12:47:55Z",
    "why_it_governs": "Checklist run; no founder decision needed: a defect in a built row, fixed in its own terms.",
    "how_this_build_will_embody_it": "Same scope pattern."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-06T12:47:55Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-06T12:47:55Z",
    "why_it_governs": "Citations require a session read.",
    "how_this_build_will_embody_it": "Every § and A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-06T12:47:55Z",
    "why_it_governs": "The rule fails a test when removed: the 7/60 limit cases fail with a fixed grace.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-06T12:47:55Z",
    "why_it_governs": "Reachable, verdict: warnings show on Pipeline → Board and the deal panel.",
    "how_this_build_will_embody_it": "DealBoard."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-06T12:47:55Z",
    "why_it_governs": "'Verified' means npm run check, named.",
    "how_this_build_will_embody_it": "Ran npm run check before commit."
  },
  {
    "id": "A35",
    "source_file": "ThinkerThinker.md",
    "line_range": "900-919",
    "read_at": "2026-12-06T12:47:55Z",
    "why_it_governs": "Named the reliance: createdAt is the deal's first event, never edited (append-only prospects).",
    "how_this_build_will_embody_it": "prospects.ts."
  },
  {
    "id": "A39",
    "source_file": "ThinkerThinker.md",
    "line_range": "1026-1041",
    "read_at": "2026-12-06T12:47:55Z",
    "why_it_governs": "Not an AI surface change, verdict: a date comparison; no model call.",
    "how_this_build_will_embody_it": "None."
  }
]
```
