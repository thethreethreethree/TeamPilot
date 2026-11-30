---
started_at: 2026-11-30T23:40:00Z
trigger: Founder "Macro Mode Off.pdf" p.5 (Objection Tracker) + picker "AI read per call (Recommended)" (RSS plan Phase 18).
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - Objection tracker

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: 0421 call_objection_reads + call_objections; objections.ts (types, prompt, strict parse, summary); objectionRead.ts (one read per transcript version, after the trackers); objectionReadCoach + engine label; /api/coach/remote/objections (GET tracker, POST read recent); ObjectionTracker on Trackers and Training; audits.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: an objection tracker: what objections customers raise on calls, which ones trip the rep, so they know what to work on.
- why-this-problem-exists: the system scored objection handling per call and counted raised/resolved, but had no objection types, so nothing could say which objections trip a rep.
- record-consulted: the PDF (EVIDENCE.md), salesMomentsPrompt (raised/resolved tally), the rubric's deliv.objectionHandling, smartTrackerScan (AI per call pattern), generateSessionArtifacts, claude.ts call/controlExempt, erasure and hide coverage tests.
- conflicts-with-framework: NONE.
- ambiguities: The read is controlExempt (day-1) like smart trackers: it records what happened (the month-1 baseline) and gives no advice; the screen shows counts only.

## FOUR-LAYER
1. build-structure: two append-only tables of codes and line numbers; one pure module; one writer.
2. operational-effect: each new call is read once; the tracker ranks types weakest first; misses open the call at the moment.
3. synergetic-comp: runs where the trackers run; managers see it on Trackers with a per-rep table, reps on Training; a miss links to the call.
4. surface: bars with counts, the latest misses, a plain definition of handled.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-11-30T23:41:00Z",
    "why_it_governs": "Understand first: the per-call tally (raised/resolved) and the rubric's objection score existed, but no types — so 'which objections trip the rep' had no data.",
    "how_this_build_will_embody_it": "A typed read per call."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-11-30T23:41:00Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at, after started_at."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-11-30T23:41:00Z",
    "why_it_governs": "Outside view: a model's 'handled' can be wrong; every miss links to the moment so a person can judge it.",
    "how_this_build_will_embody_it": "Examples open the call at ?t=."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-11-30T23:41:00Z",
    "why_it_governs": "Holistic: the read runs where the trackers run, once per transcript version, so a corrected transcript is read again and an old one isn't billed twice.",
    "how_this_build_will_embody_it": "Unique (session, version)."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-11-30T23:41:00Z",
    "why_it_governs": "Four layers: append-only codes; tracker works; on Trackers and Training; bars with counts.",
    "how_this_build_will_embody_it": "Tests + probe."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-11-30T23:41:00Z",
    "why_it_governs": "Proactive: write order and transient failures could leave a call wrongly 'read'.",
    "how_this_build_will_embody_it": "Reordered; nothing stored on no answer."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-11-30T23:41:00Z",
    "why_it_governs": "External config: only migration 0421, applied and probed live before the commit; the AI key is already configured.",
    "how_this_build_will_embody_it": "db:apply + probe."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-11-30T23:41:00Z",
    "why_it_governs": "Founder testing with partners is the record here.",
    "how_this_build_will_embody_it": "Built."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-11-30T23:41:00Z",
    "why_it_governs": "Single source: objection types and labels live in objections.ts; the database check mirrors the list.",
    "how_this_build_will_embody_it": "One list."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-11-30T23:41:00Z",
    "why_it_governs": "Append-only: reads and objections are rows; update/delete do nothing (proven live).",
    "how_this_build_will_embody_it": "Probe."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-11-30T23:41:00Z",
    "why_it_governs": "Erasure: no customer words are stored — a type, a line number and a yes/no; the transcript the line points into is what erasure blanks.",
    "how_this_build_will_embody_it": "erasureCoverage entries."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-11-30T23:41:00Z",
    "why_it_governs": "The Understanding Gate governs surfaced problems; this build surfaces none, so no signal threshold applies.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-11-30T23:41:00Z",
    "why_it_governs": "Guide, don't overtake: the tracker shows what happened; it doesn't tell the rep what to say.",
    "how_this_build_will_embody_it": "Counts only."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-11-30T23:41:00Z",
    "why_it_governs": "No claim the system can't back: calls not read are counted as not read; an unusable answer isn't 'no objections'.",
    "how_this_build_will_embody_it": "Read rows with status."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-11-30T23:41:00Z",
    "why_it_governs": "Measurement: handled is about the customer's response (accepted or moved on), not whether the rep followed a script.",
    "how_this_build_will_embody_it": "Definition on screen."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-11-30T23:41:00Z",
    "why_it_governs": "Checklist: built from the founder's picker choice, written into the plan first.",
    "how_this_build_will_embody_it": "07-BUILD-ORDER and 02-FEATURE-MENU rows."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-11-30T23:41:00Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-11-30T23:41:00Z",
    "why_it_governs": "Citations require a session read.",
    "how_this_build_will_embody_it": "Every §/A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-11-30T23:41:00Z",
    "why_it_governs": "A lesson sits in a gate: the fixed types are a database CHECK as well as code.",
    "how_this_build_will_embody_it": "0421 check; probe."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-11-30T23:41:00Z",
    "why_it_governs": "Schema-complete is not built: the tracker is on Trackers and Training, and new calls are read automatically.",
    "how_this_build_will_embody_it": "Mounted; wired into generateSessionArtifacts."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-11-30T23:41:00Z",
    "why_it_governs": "Verified means the canonical command ran.",
    "how_this_build_will_embody_it": "npm run check, exit code read, before the commit."
  }
]
```
