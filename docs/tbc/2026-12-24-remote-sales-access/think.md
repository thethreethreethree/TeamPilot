---
started_at: 2026-12-23T21:34:58Z
trigger: the owner's request to apply Moses's revisions, add a code that gives a client Remote Sales only and lands them there on every login, and the review rule for every push.
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - A Remote Sales only code locks a company to Remote Sales and lands it there

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: a remote_sales pilot code and lock; the Remote Sales shell covers the hub sidebar for a locked account and carries sign-out and People; managers open on a Team tab holding the board; the door figures Moses marked are collapsed on the Remote Sales board
- canonical-gate: `npm run check` (with local Postgres 16 on 5433)

## UNDERSTANDING
- request-restated: Moses signed up and landed on the hub with every module in the sidebar; he wants reps to go straight to Remote Sales with no sidebar, a manager page like the door to door board, and the door figures out of the phone teams board
- why-this-problem-exists: [OBSERVED] companies.access_module allowed care and sales_coach only, the Remote Sales shell renders inside the hub frame, and the manager board sat on Calls under a collapsed More while managers opened on their own Profile
- record-consulted: [OBSERVED] moduleAccess.ts, landing.ts, the middleware lock, migrations 0197, 0199, 0207 and 0539, the live redeem_pilot_code body and check constraints read only from production, and pitch outcomes by channel.
- conflicts-with-framework: NONE.
- ambiguities: [INFERRED] the Team tab for managers supersedes the 2026-12-16 rule that managers see only the reps tabs, because the owner asked for Moses's revision to be applied; reps keep that rule unchanged.

## FOUR-LAYER
1. a redeemed remote_sales code creates a company locked to Remote Sales with the redeemer as admin and Sales Coach admin
2. every member of that company lands in Remote Sales and is sent back there from any other dashboard page
3. a notice's call link and reps added later still reach Remote Sales pages
4. the locked shell covers the hub sidebar, offers sign-out and People, and the board keeps presentations, sold and close rate up front

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-23T21:34:58Z",
    "why_it_governs": "The landing problem was diagnosed from the record before any change: a Remote Sales lock did not exist (access_module allowed care and sales_coach only) and the shell never covered the hub sidebar.",
    "how_this_build_will_embody_it": "think."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-23T21:34:58Z",
    "why_it_governs": "CLAUDE.md and ThinkerThinker.md are in the tree and were opened this session; the hashes in the front matter match the files.",
    "how_this_build_will_embody_it": "front matter."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-23T21:34:58Z",
    "why_it_governs": "Outside view: a client who bought only Remote Sales signs up and meets a hub of a dozen modules it never bought, which is the confusion Moses reported.",
    "how_this_build_will_embody_it": "why."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-23T21:34:58Z",
    "why_it_governs": "Holistic: the lock touches the middleware, the login landing, the redeem route, three module layouts, the notification links and the start-call panel; each was traced and changed or left with a reason.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-23T21:34:58Z",
    "why_it_governs": "Four layers: structure (one lock type, one landing map), it works (harness claim on real Postgres), it composes (notices, voice link, reps added later), surface (no sidebar, sign-out, People).",
    "how_this_build_will_embody_it": "layers."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-23T21:34:58Z",
    "why_it_governs": "Proactive audit found that 0207 had dropped 0199s profile lock and care plan check in production, and that locked Sales Coach and C.A.R.E accounts had no sign-out; both are fixed here.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-23T21:34:58Z",
    "why_it_governs": "External config: none; the codes are rows in pilot_codes and the lock is a column, both inside the database this repo migrates.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-23T21:34:58Z",
    "why_it_governs": "Ground-up: schema check constraints first, then the definer function, then the middleware decision, then the layouts and the shell.",
    "how_this_build_will_embody_it": "record."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-23T21:34:58Z",
    "why_it_governs": "Single source: the lock verdict comes from lockFromPilotModule and redirectForLock in one file, which the middleware and the layouts consume instead of re-deriving the path rules.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "339-346",
    "read_at": "2026-12-23T21:34:58Z",
    "why_it_governs": "Append-only is untouched: redeeming a code updates the code row and creates a company, as the existing redemption already did; no event history changes.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-23T21:34:58Z",
    "why_it_governs": "Legal erasure is untouched; no personal data is deleted or stored by this change beyond the redeeming email the existing function already records.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-23T21:34:58Z",
    "why_it_governs": "The understanding gate is untouched; the board shows the same counted pitches, with the phone teams close rate over calls that carry an outcome.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-23T21:34:58Z",
    "why_it_governs": "Guide, not overtake: the door figures and point averages are collapsed, not removed, so a manager still opens them when wanted.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-23T21:34:58Z",
    "why_it_governs": "Honesty: no call outcome reads as no call outcomes yet, never as a 0 percent close rate; doors stay 0 for a phone team rather than an invented figure.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-23T21:34:58Z",
    "why_it_governs": "Measurement: the board and the reps own Profile use one close rate rule, sold of the calls with an outcome, pinned by a test.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "450-500",
    "read_at": "2026-12-23T21:34:58Z",
    "why_it_governs": "Checklist run: diagnosed from the record, no failed approach repeated, ripple traced across every consumer of the lock.",
    "how_this_build_will_embody_it": "request."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-23T21:34:58Z",
    "why_it_governs": "Methodology in the tree: ThinkerThinker.md was opened this session at the cited ranges before this record was written.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-23T21:34:58Z",
    "why_it_governs": "Every asset cited here was re-read in this session; the read times below are the times of that reading.",
    "how_this_build_will_embody_it": "manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-23T21:34:58Z",
    "why_it_governs": "Gate the lesson: the lost profile lock is now asserted by a SQL harness claim that fails if the function loses it again.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-23T21:34:58Z",
    "why_it_governs": "Schema is not built: the new lock is reachable end to end, from the redeem page label through the function to the middleware and the landing.",
    "how_this_build_will_embody_it": "layers."
  },
  {
    "id": "A35",
    "source_file": "ThinkerThinker.md",
    "line_range": "900-919",
    "read_at": "2026-12-23T21:34:58Z",
    "why_it_governs": "Named reliance: the owner codes are a production data write made only after this migration is applied, and they are never committed.",
    "how_this_build_will_embody_it": "ambiguities."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-23T21:34:58Z",
    "why_it_governs": "Verified means npm run check with its exit code and the harness run on local Postgres 16, not the scoped vitest runs.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A39",
    "source_file": "ThinkerThinker.md",
    "line_range": "1026-1041",
    "read_at": "2026-12-23T21:34:58Z",
    "why_it_governs": "No AI surface is added or changed; the board reads counts, so no multi-party text reaches a model in this build.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§5",
    "source_file": "CLAUDE.md",
    "line_range": "432-449",
    "read_at": "2026-12-23T23:42:39Z",
    "why_it_governs": "Knowledge is not intelligence and objections are data: the first version of the time zone trigger matched the zone list exactly and looked finished, and the supervisor's NOT READY showed a lowercase zone Postgres would use being refused with an untrue sentence; that objection was taken in and the trigger rebuilt rather than defended.",
    "how_this_build_will_embody_it": "Every reviewer finding is answered by a change or a written reason on the record, and a fix that only looks complete is sent back to the same reviewer before it ships."
  },
  {
    "id": "A10",
    "source_file": "ThinkerThinker.md",
    "line_range": "260-273",
    "read_at": "2026-12-23T23:42:39Z",
    "why_it_governs": "The system now sets a company setting on the owner's behalf from their browser, at redemption and at the end of the setup wizard; a setting the system chose about them must be visible to them, not a silent read they never see.",
    "how_this_build_will_embody_it": "The redeem done screen names the zone that was saved and the wizard's last step says which zone launch will set, both pointing to Settings where it can be changed."
  },
  {
    "id": "A18",
    "source_file": "ThinkerThinker.md",
    "line_range": "431-454",
    "read_at": "2026-12-23T23:42:39Z",
    "why_it_governs": "Managers of a Remote Sales company now land on a Team board that surfaces each rep's calls and scores to the person with authority over them, so the words on that board decide whether it invites coaching or punishment.",
    "how_this_build_will_embody_it": "The changes after the push add no label that describes a rep: the time zone and finance work surface no data about a person, so any new wording on the Team board is reviewed against this asset before it ships."
  },
  {
    "id": "A21",
    "source_file": "ThinkerThinker.md",
    "line_range": "530-560",
    "read_at": "2026-12-23T23:42:39Z",
    "why_it_governs": "The company day is one concept used across modules: Remote Sales, the schedule, finance and onboarding each read the company zone, and fixing it in one creation path while another, or the finance routes, still used UTC is the same-name-different-behavior failure.",
    "how_this_build_will_embody_it": "Both company creation paths save the owner zone, the database refuses a zone any module could misread, and finance routes that chose a day from UTC were swept and moved to the database company day."
  },
  {
    "id": "A14",
    "source_file": "ThinkerThinker.md",
    "line_range": "335-358",
    "read_at": "2026-12-24T05:45:09Z",
    "why_it_governs": "A failed read held in state is not the same fact as a person seeing it: each finance page has a first-load branch, a kept-figures notice branch and a retry branch, and the failure or its reason reaching one of them proves nothing about the others.",
    "how_this_build_will_embody_it": "Each branch has a render test that reads the words on screen: the first-load line, the notice over kept figures, Trying while a retry runs, and It still did not load after a second failure, and the controls page keeps its live-error versus live-empty split for delegations."
  },
  {
    "id": "A11",
    "source_file": "ThinkerThinker.md",
    "line_range": "275-292",
    "read_at": "2026-12-24T15:11:50Z",
    "why_it_governs": "The shorter call summary is written by the model about a rep, and a shorter brief tempts a one-line verdict on how the rep did; the rule is that the System surfaces what was said and done on the call and leaves the judgment of the rep to the people reading it.",
    "how_this_build_will_embody_it": "The summary prompt in salesSummary.ts asks for three to five plain sentences under 90 words: who the customer is and what they need, the facts they gave, any objection, and what was agreed or the next step, and never for a grade or a verdict on the rep; the comment there points back to this asset."
  },
  {
    "id": "§3.6",
    "source_file": "CLAUDE.md",
    "line_range": "406-410",
    "read_at": "2026-12-25T12:30:17Z",
    "why_it_governs": "Make learning visible: the stored dissect, growth review, summary and After Pitch review are what a rep sees of the System's read, so a second press must show the run still being worked on rather than buy a duplicate that looks like a new read.",
    "how_this_build_will_embody_it": "A press while a run is working answers in words and pays for nothing; the stored result is what the screen reads back."
  },
  {
    "id": "A16",
    "source_file": "ThinkerThinker.md",
    "line_range": "383-405",
    "read_at": "2026-12-25T12:30:17Z",
    "why_it_governs": "Several AI surfaces write the same call's review data (the call summary brief and the full summary, the meeting review and its reload), so runs on one call must compose through one claim per call rather than race and leave two different answers.",
    "how_this_build_will_embody_it": "The brief and the full summary share one claim key per call, and every paid sales-call route claims through one helper."
  },
  {
    "id": "A17",
    "source_file": "ThinkerThinker.md",
    "line_range": "407-430",
    "read_at": "2026-12-26T00:16:29Z",
    "why_it_governs": "The C.A.R.E summarize route serves two contracts at once: the agent-facing summary in a standard-mode agent's coaching voice, and the customer-facing reply, which must stay plain; moving that route behind a run claim must keep both contracts rather than optimize the claim alone.",
    "how_this_build_will_embody_it": "The summarize route keeps the experience-mode branch for the agent and the plain reply for the customer inside the claimed run, unchanged."
  }
]
```
