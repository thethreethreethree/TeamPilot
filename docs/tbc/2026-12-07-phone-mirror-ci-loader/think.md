---
started_at: 2026-12-07T02:15:45Z
trigger: CI failed on 0304ec24 (Test step) after a green local npm run check; the previous two commits were green in CI.
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - The phone-mirror drift test loads the phone's files without the phone's dependencies, so it runs in CI

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: src/lib/__tests__/mobileLogicMirrors.test.ts: phone modules are read as text, type-stripped with TypeScript's transpileModule and evaluated, instead of imported through vite. A loader guard refuses a phone file that imports anything.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: A23 standing goal; fix the red CI from the previous commit.
- why-this-problem-exists: Reproduced in a clean worktree without mobile/ios-app/node_modules: vite transforms a phone file with mobile/ios-app/tsconfig.json, which extends expo/tsconfig.base from the phone's own node_modules; CI never installs them, so the transform failed with 'Tsconfig not found'. Locally those modules exist, so the local check could not see it.
- record-consulted: CI runs npm run test on the website install only; mobileRoleMirrors reads phone files as text and stayed green; transpileModule reads no tsconfig.
- conflicts-with-framework: NONE.
- ambiguities: None.

## FOUR-LAYER
1. build-structure: the test no longer depends on an install CI doesn't do.\n2. operational-effect: CI can be green again.\n3. composition: same guard, now reachable in CI.\n4. UI: none.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-07T02:15:46Z",
    "why_it_governs": "Diagnosed from the record before changing anything: previous CI green, this one red, reproduced in a clean tree with the exact error.",
    "how_this_build_will_embody_it": "why."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-07T02:15:46Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at and compared byte-for-byte with HEAD."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-07T02:15:46Z",
    "why_it_governs": "Outside view: the phone's comment called the website wrong; the latest migration showed the phone was.",
    "how_this_build_will_embody_it": "findings."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-07T02:15:46Z",
    "why_it_governs": "Holistic: only the button's audience changes; the database enforces as before.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-07T02:15:46Z",
    "why_it_governs": "No user flow changes; the CI pipeline is the workflow, and it is the one restored.",
    "how_this_build_will_embody_it": "layers."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-07T02:15:46Z",
    "why_it_governs": "Checked the sibling test reads phone files as text, which is why it never broke.",
    "how_this_build_will_embody_it": "record."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-07T02:15:46Z",
    "why_it_governs": "External config: none; the change is a role list in the app and a test reading migrations already in the repo, so no dashboard, env or secret is involved.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-07T02:15:46Z",
    "why_it_governs": "Ground-up: the audit started at the database rules the phone copies.",
    "how_this_build_will_embody_it": "trigger."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-07T02:15:46Z",
    "why_it_governs": "The drift test still runs the phone's own functions against the website's verdicts.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-12-07T02:15:46Z",
    "why_it_governs": "Append-only unaffected, verdict: no table change; the audit row is an append.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-07T02:15:46Z",
    "why_it_governs": "Erasure unaffected, verdict: account briefs keep their existing erasure path; nothing new stored.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-07T02:15:46Z",
    "why_it_governs": "Understanding gate unaffected, verdict: no problem or signal schema change.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-07T02:15:46Z",
    "why_it_governs": "Guide-don't-overtake unaffected, verdict: a download tool.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-07T02:15:46Z",
    "why_it_governs": "Control window unaffected, verdict: no AI.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-07T02:15:46Z",
    "why_it_governs": "Measurement unaffected, verdict: no metric changes.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-12-07T02:15:46Z",
    "why_it_governs": "Checklist run; no founder decision needed: the database is the authority.",
    "how_this_build_will_embody_it": "record."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-07T02:15:46Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-07T02:15:46Z",
    "why_it_governs": "Citations require a session read; this read caught the wrong A39 citation.",
    "how_this_build_will_embody_it": "Every § and A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-07T02:15:46Z",
    "why_it_governs": "Six mutants killed after the loader change.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-07T02:15:46Z",
    "why_it_governs": "Reachable in CI without the phone install: proven in a clean worktree.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-07T02:15:46Z",
    "why_it_governs": "'Verified' means the named commands with exit codes.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A35",
    "source_file": "ThinkerThinker.md",
    "line_range": "900-919",
    "read_at": "2026-12-07T02:15:46Z",
    "why_it_governs": "Named the reliance: the migrations folder is the record of the deployed functions (the migration audit replays it).",
    "how_this_build_will_embody_it": "record."
  },
  {
    "id": "A39",
    "source_file": "ThinkerThinker.md",
    "line_range": "1026-1041",
    "read_at": "2026-12-07T02:15:46Z",
    "why_it_governs": "Not an AI surface, verdict: role lists only.",
    "how_this_build_will_embody_it": "None."
  }
]
```
