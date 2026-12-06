---
started_at: 2026-12-06T04:25:44Z
trigger: Self-review of the E30-E36 diffs: managerEmails (E30) returned 'failed' on a returned error but let a thrown read escape, and looked up only the first 200 manager ids.
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - Manager copy lookup fails soft and reads every manager

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: managerEmail.ts: whole lookup inside try/catch returning 'failed'; profiles read in chunks of 200 instead of a single slice(0,200). managerEmail.test.ts +2 (thrown read; 205 ids).
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: A23: verify and audit the work shipped this session; fix what the review finds.
- why-this-problem-exists: listEngage awaits managerEmails without a catch, so a network throw from auth.admin.getUserById failed the whole Engage GET (Today, deal panel) for one missing CC address; and a manager past the 200th would read as 'no manager', silently opening the email without the copy the flow asks for.
- record-consulted: E30 (6551154) designed 'failed' to mean 'say the copy could not be filled'; the route's only catch is EngageReadError, so any other throw becomes a 500. getUserById is a network call per manager.
- conflicts-with-framework: NONE.
- ambiguities: None: 'failed' already has a screen message; the fix routes the thrown case into it.

## FOUR-LAYER
1. build-structure: one function, one failure value for every failure.
2. operational-effect: an auth outage leaves Today readable with a 'couldn't fill the copy' note; 205 managers all resolve.
3. composition: day route and draft route don't pass a lookup and are unchanged.
4. UI: unchanged; the existing failed notice now covers the thrown case.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-06T04:26:34Z",
    "why_it_governs": "Understand first: traced who catches what between managerEmails, listEngage and the enrolments route before changing the failure path, because the route only catches EngageReadError.",
    "how_this_build_will_embody_it": "enrolments/route.ts, today.ts."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-06T04:26:34Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at, after started_at."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-06T04:26:34Z",
    "why_it_governs": "Outside view: a rep cannot tell 'my manager's address could not be read' from 'Engage is broken' when the whole list 500s, so a narrow failure must stay narrow.",
    "how_this_build_will_embody_it": "why."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-06T04:26:34Z",
    "why_it_governs": "Holistic: only the enrolments route passes a lookup; day and draft routes are untouched, because they never open an email with a copy.",
    "how_this_build_will_embody_it": "grep of listEngage callers."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-06T04:26:34Z",
    "why_it_governs": "Traced: rep opens Today during an auth blip; the list loads and the email step says the copy couldn't be filled, so they can still work every other step.",
    "how_this_build_will_embody_it": "thrown-read test."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-06T04:26:34Z",
    "why_it_governs": "Found by proactive review of this session's diffs rather than a report, because a thrown network error is invisible to the happy-path tests E30 shipped.",
    "how_this_build_will_embody_it": "findings."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-06T04:26:34Z",
    "why_it_governs": "Depends on Supabase auth admin reads that already work in production for E30, so no new outside setting is introduced; a failure now shows on the step instead of breaking the page.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-06T04:26:34Z",
    "why_it_governs": "Ground-up: schema, library, routes, screens.",
    "how_this_build_will_embody_it": "Order of the build."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-06T04:26:34Z",
    "why_it_governs": "One verdict: managerEmails returns 'failed' for every failure kind and listEngage consumes it, so no caller re-derives whether the copy is fillable.",
    "how_this_build_will_embody_it": "today.ts."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-12-06T04:26:34Z",
    "why_it_governs": "Read-only: auth and profiles are read, nothing is written, so append-only is untouched.",
    "how_this_build_will_embody_it": "managerEmail.ts."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-06T04:26:34Z",
    "why_it_governs": "Only manager addresses are read in memory and never stored, so there is nothing new for erasure to cover.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-06T04:26:34Z",
    "why_it_governs": "No problem surfaced by the System.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-06T04:26:34Z",
    "why_it_governs": "Not a suggestion surface: a list the manager filters and reads.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-06T04:26:34Z",
    "why_it_governs": "Fails loud: an unreadable address is announced on the step, never sent as an email that silently drops the manager.",
    "how_this_build_will_embody_it": "refused tests."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-06T04:26:34Z",
    "why_it_governs": "No metric changes: the fix touches a lookup used to address an email, which feeds no score, count or report.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-12-06T04:26:34Z",
    "why_it_governs": "Checklist run; no founder decision needed.",
    "how_this_build_will_embody_it": "Same scope pattern."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-06T04:26:34Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-06T04:26:34Z",
    "why_it_governs": "Citations require a session read.",
    "how_this_build_will_embody_it": "Every § and A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-06T04:26:34Z",
    "why_it_governs": "Each rule fails a test when removed (mutations).",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-06T04:26:34Z",
    "why_it_governs": "Reachable: the copy notice renders on every due email step on Today that copies the manager.",
    "how_this_build_will_embody_it": "StepCard."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-06T04:26:34Z",
    "why_it_governs": "'Verified' means npm run check, named.",
    "how_this_build_will_embody_it": "Ran npm run check before commit."
  },
  {
    "id": "A35",
    "source_file": "ThinkerThinker.md",
    "line_range": "900-919",
    "read_at": "2026-12-06T04:26:34Z",
    "why_it_governs": "Named the reliance: the enrolments route catches only EngageReadError, which is why a throw had to be turned into a value here.",
    "how_this_build_will_embody_it": "enrolments/route.ts."
  },
  {
    "id": "A39",
    "source_file": "ThinkerThinker.md",
    "line_range": "1026-1041",
    "read_at": "2026-12-06T04:26:34Z",
    "why_it_governs": "Not an AI surface: an email address put into a mail link by the rep's own click; no model reads or writes it.",
    "how_this_build_will_embody_it": "RemoteEngage mailto."
  }
]
```
