---
started_at: 2026-12-10T00:27:07Z
trigger: Founder 2026-12-10 urgent full review; production read showed storage 55.4% of the assumed free-plan quota that suspended the project on 2026-11-11, and OPEN.md: no monitor watches health.
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - Production health is checked every 30 minutes, and a fault emails us

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: CI: .github/workflows/health-watch.yml (every 30 min + manual) runs scripts/smoke/health-watch.mjs, which fails on a non-200, status not ok, database unreachable, llmReady/transcription/scheduledJobs false, or a quota level past ok. OPEN.md: the storage measurement, the founder's plan-upgrade decision with its steps, and the monitor entry.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: Founder 2026-12-10 (urgent review; no poorly built product in front of clients).
- why-this-problem-exists: Error reporting and email are off in production and the post-deploy smoke runs only on a deploy; a lapsed key, a stopped cron or a filling quota would be found by a client first. The storage quota suspended the project once already.
- record-consulted: [OBSERVED] /api/health live: status ok, llmReady, transcription, scheduledJobs true, fileStorage 55.4% quotaSource default-free-plan. [OBSERVED] storage.objects assets-v1 566.8 MB, +23.9 MB in 7 days (sizes only). [OBSERVED] Workflows: ci, mobile, post-deploy-smoke (deployment_status only). [OBSERVED] The repository is public, so scheduled runs are not billed. [OBSERVED] Founder picker 2026-12-09: Upgrade Supabase plan.
- conflicts-with-framework: NONE.
- ambiguities: [ASSUMED] GitHub emails the owner on a failed scheduled run (default notification settings). Sentry is still off; health cannot see errors inside requests. GitHub may delay or skip scheduled runs under load. No retention or upload-block code was built (the founder chose the plan upgrade).

## FOUR-LAYER
1. build-structure: one pure verdict function, one workflow, beside the existing smoke.
2. operational-effect: a production fault becomes a failed run and an email within about 30 minutes.
3. composition: complements the post-deploy smoke (on deploy) with a between-deploys watch.
4. UI: plain FAIL lines in the run log.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-10T00:27:09Z",
    "why_it_governs": "Each finding was traced in the code before a change.",
    "how_this_build_will_embody_it": "record."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-10T00:27:09Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at and compared byte-for-byte with HEAD."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-10T00:27:09Z",
    "why_it_governs": "Outside view: what a client sees in a demo — a lost pitch, a wrong count, a page that never changes.",
    "how_this_build_will_embody_it": "why."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-10T00:27:09Z",
    "why_it_governs": "Holistic: the read layer's fixes serve every board that reads them (Breakdown, rubric screens).",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-10T00:27:09Z",
    "why_it_governs": "Operator flow: a key lapses or storage fills; within about 30 minutes a failed run and an email say which.",
    "how_this_build_will_embody_it": "layers."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-10T00:27:09Z",
    "why_it_governs": "Eleventh item of the urgent review: production read, storage risk raised as a founder picker, unwatched health closed.",
    "how_this_build_will_embody_it": "findings."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-10T00:27:09Z",
    "why_it_governs": "External config (keys, cron secret, plan quota) now fails loud on a schedule instead of silently.",
    "how_this_build_will_embody_it": "why."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-10T00:27:09Z",
    "why_it_governs": "Ground-up: the paging helper first, then each route, then the screen.",
    "how_this_build_will_embody_it": "record."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-10T00:27:09Z",
    "why_it_governs": "The watch consumes /api/health's own verdicts rather than re-probing each dependency.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-12-10T00:27:09Z",
    "why_it_governs": "No event or row semantics changed; deferral keeps the pitch's status and attempt count.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-10T00:27:09Z",
    "why_it_governs": "Erasure unaffected: no data path changed.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-10T00:27:09Z",
    "why_it_governs": "Understanding gate unaffected, verdict: no problem surfacing changes.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-10T00:27:09Z",
    "why_it_governs": "Guide-don't-overtake unaffected: no AI.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-10T00:27:09Z",
    "why_it_governs": "Unaffected: read paths only; no AI.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-10T00:27:09Z",
    "why_it_governs": "Unaffected: no product figure changed.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-12-10T00:27:09Z",
    "why_it_governs": "Checklist run; no founder decision was needed (no choice among courses).",
    "how_this_build_will_embody_it": "request."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-10T00:27:09Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-10T00:27:09Z",
    "why_it_governs": "Citations require a session read; every cited § and A is in this manifest.",
    "how_this_build_will_embody_it": "Every § and A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-10T00:27:09Z",
    "why_it_governs": "Each flag has a test that fails if its check is removed; the live run failed on a 404 path.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-10T00:27:09Z",
    "why_it_governs": "Reachable: the test runs in npm run check; the workflow runs on GitHub's schedule.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-10T00:27:09Z",
    "why_it_governs": "'Verified' means the named commands with exit codes.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A35",
    "source_file": "ThinkerThinker.md",
    "line_range": "900-919",
    "read_at": "2026-12-10T00:27:09Z",
    "why_it_governs": "Named the reliance: GitHub's default failure emails reach the owner.",
    "how_this_build_will_embody_it": "ambiguities."
  },
  {
    "id": "A39",
    "source_file": "ThinkerThinker.md",
    "line_range": "1026-1041",
    "read_at": "2026-12-10T00:27:09Z",
    "why_it_governs": "AI surface unaffected: the watch only reads whether the AI provider is ready, it calls no model and changes no prompt or output.",
    "how_this_build_will_embody_it": "scope."
  }
]
```
