---
started_at: 2026-12-05T23:50:30Z
trigger: Gap scan 2026-11-30 (docs/audits/2026-11-30-gong-gap-scan.md:302) and recheck 2026-12-03: F24.3 PARTIAL - no CC/BCC presets, no {my_manager}.
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - Engage steps can say who is sending - {my_name} and {my_manager}

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: flows.ts fillTemplate (two placeholders); today.ts reads each rep's name and manager's name through the caller's client; RemoteEngage hint text; flows + today tests; Engage build order E20.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: Build toward Gong parity (founder goal); the placeholder half of F24.3 needs no external config or decision.
- why-this-problem-exists: A flow written once for a team could greet the customer by name but could not sign off as the sending rep or mention their manager, so reps edited every email by hand.
- record-consulted: fillTemplate fills {first_name},{name},{company},{deal} and leaves a gap visible as [key]. Today fills a step for the enrolment's rep. profiles hold full_name and manager_id but no email (emails live in auth), so a CC preset needs an admin read of auth users - left open.
- conflicts-with-framework: NONE.
- ambiguities: {my_name}/{my_manager} mean the enrolment's rep and that rep's manager (the sender), also when a manager views the item [INFERRED: the rep sends]. CC/BCC presets stay open: they need manager emails from auth (admin read) [OBSERVED: profiles has no email]. Methodology read at read_at.

## FOUR-LAYER
1. build-structure: two keys in the one filler; one extra profiles read (two batches) through the caller's client; no schema change.
2. operational-effect: the step text names the sender and their manager; a missing one shows [my_manager] before sending.
3. composition: a failed people read leaves gaps visible but the day still loads (other reads still throw as before).
4. UI: the flow editor's hint lists the new placeholders.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-05T23:51:50Z",
    "why_it_governs": "Understand first: read the filler, who a step is filled for, and where names and emails live.",
    "how_this_build_will_embody_it": "Record."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-05T23:51:50Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at, after started_at."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-05T23:51:50Z",
    "why_it_governs": "Outside view: a rep sending a team flow wants it to sign as them without editing every email.",
    "how_this_build_will_embody_it": "Placeholders."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-05T23:51:50Z",
    "why_it_governs": "Holistic: existing placeholders and Today's other reads unchanged; a failed people read doesn't fail the day.",
    "how_this_build_will_embody_it": "today.sender test."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-05T23:51:50Z",
    "why_it_governs": "Four layers checked; the editor hint names the new keys.",
    "how_this_build_will_embody_it": "RemoteEngage."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-05T23:51:50Z",
    "why_it_governs": "Proactive: found the CC half needs auth emails; left open and recorded rather than reading auth with an admin client.",
    "how_this_build_will_embody_it": "Findings."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-05T23:51:50Z",
    "why_it_governs": "No external config involved.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-05T23:51:50Z",
    "why_it_governs": "Ground-up: schema, library, routes, screens.",
    "how_this_build_will_embody_it": "Order of the build."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-05T23:51:50Z",
    "why_it_governs": "The filler stays the single place a step's text is filled.",
    "how_this_build_will_embody_it": "fillTemplate."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-12-05T23:51:50Z",
    "why_it_governs": "The guard replays the appended attempt/result events; nothing is edited.",
    "how_this_build_will_embody_it": "Read of events, no update."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-05T23:51:50Z",
    "why_it_governs": "No customer data added or stored.",
    "how_this_build_will_embody_it": "Names of the rep and manager only, in memory."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-05T23:51:50Z",
    "why_it_governs": "No problem surfaced by the System.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-05T23:51:50Z",
    "why_it_governs": "Guide: counts and times, no verdicts or targets.",
    "how_this_build_will_embody_it": "DoorAverages copy."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-05T23:51:50Z",
    "why_it_governs": "Honest: untimed pitches say so; times say where they're measured from; a missing time is '—', never 0.",
    "how_this_build_will_embody_it": "UI copy, averageFieldStats test."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-05T23:51:50Z",
    "why_it_governs": "Measurement: each average states how many pitches it rests on.",
    "how_this_build_will_embody_it": "firstQuestionFrom/pitchStartFrom."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-12-05T23:51:50Z",
    "why_it_governs": "Checklist: founder decision recorded (keep word times).",
    "how_this_build_will_embody_it": "Memory + trigger."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-05T23:51:50Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-05T23:51:50Z",
    "why_it_governs": "Citations require a session read.",
    "how_this_build_will_embody_it": "Every § and A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-05T23:51:50Z",
    "why_it_governs": "The bound is code with a test that fails without it.",
    "how_this_build_will_embody_it": "Mutation check recorded in commands."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-05T23:51:50Z",
    "why_it_governs": "A backfill run only from a local script is not part of the product.",
    "how_this_build_will_embody_it": "Wired into the pitch cron (invariant:audit enforced it)."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-05T23:51:50Z",
    "why_it_governs": "'Verified' means npm run check, named.",
    "how_this_build_will_embody_it": "Ran npm run check before commit."
  },
  {
    "id": "A35",
    "source_file": "ThinkerThinker.md",
    "line_range": "900-919",
    "read_at": "2026-12-05T23:51:50Z",
    "why_it_governs": "Named the reliance: re-reading A39 for this build changed the design (residual → fixed).",
    "how_this_build_will_embody_it": "findings (1)."
  },
  {
    "id": "A39",
    "source_file": "ThinkerThinker.md",
    "line_range": "1026-1041",
    "read_at": "2026-12-05T23:51:50Z",
    "why_it_governs": "Rep/customer comes from the recording's speakers plus the read's one rep pick; no per-line guessing.",
    "how_this_build_will_embody_it": "doorConversation returns null without a named rep (tested)."
  }
]
```
