---
started_at: 2026-12-07T02:37:12Z
trigger: Continuing the phone mirror audit after 8a1a2bf: gamification/calibration.ts restates the website's calibration threshold, judged dimensions and overall verdict.
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - The phone's AI-calibration verdicts are run against the website's computeCalibration

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: mobileLogicMirrors.test.ts: same JUDGED_DIMENSIONS and threshold; dimensionTrustworthy and overallTrustworthy compared with computeCalibration's per-dimension and overall verdicts on reports at, under and over the 1.5 line after rounding. No app code changes: the copies agree.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: A23 standing goal; ground-up audit of the phone app's copied rules.
- why-this-problem-exists: This verdict tells a manager whether the AI scorer can be trusted; the phone's header names a past case where a local copy of a server rule silently disagreed for months.
- record-consulted: The screen renders the server's trustworthy field; the phone's functions state the rule and are pinned. The phone's scoresComplete (each of five an integer 0-10) matches the route's zod SubmitBody.
- conflicts-with-framework: NONE.
- ambiguities: None: the phone helper returns false for an unmeasured dimension, while the screen renders the server's null; pinned as the known difference.

## FOUR-LAYER
1. build-structure: same loader.\n2. operational-effect: none at runtime.\n3. composition: runs on every website check and CI.\n4. UI: none.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-07T02:37:13Z",
    "why_it_governs": "Read both calibration modules and the route's submit schema before deciding the copies agree.",
    "how_this_build_will_embody_it": "record."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-07T02:37:13Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at and compared byte-for-byte with HEAD."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-07T02:37:13Z",
    "why_it_governs": "Outside view: the phone's comment called the website wrong; the latest migration showed the phone was.",
    "how_this_build_will_embody_it": "findings."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-07T02:37:13Z",
    "why_it_governs": "Holistic: only the button's audience changes; the database enforces as before.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-07T02:37:13Z",
    "why_it_governs": "Traced: the calibration screen shows the server's verdict; the phone helpers are pinned, not wired; no flow changes.",
    "how_this_build_will_embody_it": "record."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-07T02:37:13Z",
    "why_it_governs": "Continued the same audit to the next copied rule, and checked the neighbouring score-entry rule against the route.",
    "how_this_build_will_embody_it": "record."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-07T02:37:13Z",
    "why_it_governs": "External config: none; the change is a role list in the app and a test reading migrations already in the repo, so no dashboard, env or secret is involved.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-07T02:37:13Z",
    "why_it_governs": "Ground-up: the audit started at the database rules the phone copies.",
    "how_this_build_will_embody_it": "trigger."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-07T02:37:13Z",
    "why_it_governs": "The phone's copy now runs against its source in the drift test.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-12-07T02:37:13Z",
    "why_it_governs": "Append-only unaffected, verdict: no table change; the audit row is an append.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-07T02:37:13Z",
    "why_it_governs": "Erasure unaffected, verdict: account briefs keep their existing erasure path; nothing new stored.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-07T02:37:13Z",
    "why_it_governs": "Understanding gate unaffected, verdict: no problem or signal schema change.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-07T02:37:13Z",
    "why_it_governs": "Guide-don't-overtake unaffected, verdict: a download tool.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-07T02:37:13Z",
    "why_it_governs": "Control window unaffected, verdict: no AI.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-07T02:37:13Z",
    "why_it_governs": "Measurement unaffected, verdict: no metric changes.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-12-07T02:37:13Z",
    "why_it_governs": "Checklist run; no founder decision needed: the database is the authority.",
    "how_this_build_will_embody_it": "record."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-07T02:37:13Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-07T02:37:13Z",
    "why_it_governs": "Citations require a session read; this read caught the wrong A39 citation.",
    "how_this_build_will_embody_it": "Every § and A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-07T02:37:13Z",
    "why_it_governs": "Each of the six mutants (strict comparison, moved threshold on either side, empty report as false, unmeasured counted, a dimension dropped) made the test fail.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-07T02:37:13Z",
    "why_it_governs": "Reachable in CI: the loader needs no phone install.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-07T02:37:13Z",
    "why_it_governs": "'Verified' means the named commands with exit codes.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A35",
    "source_file": "ThinkerThinker.md",
    "line_range": "900-919",
    "read_at": "2026-12-07T02:37:13Z",
    "why_it_governs": "Named the reliance: the migrations folder is the record of the deployed functions (the migration audit replays it).",
    "how_this_build_will_embody_it": "record."
  },
  {
    "id": "A39",
    "source_file": "ThinkerThinker.md",
    "line_range": "1026-1041",
    "read_at": "2026-12-07T02:37:13Z",
    "why_it_governs": "Not an AI surface, verdict: role lists only.",
    "how_this_build_will_embody_it": "None."
  }
]
```
