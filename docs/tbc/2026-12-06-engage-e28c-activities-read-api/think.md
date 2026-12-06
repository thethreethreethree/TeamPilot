---
started_at: 2026-12-06T02:06:30Z
trigger: E28 record finding (2) (docs/tbc/2026-12-06-engage-e28-digital-interactions): the public read API doesn't list activities.
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - Activities in the public read API; deals carry last reply and last meeting

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: publicApiRead: resource 'activities' (company-pinned, newest logged first, facts only, no hash); deals read adds lastReplyAt/lastMeetingAt (0439/0440); GET on /api/v1/activities; apiReference entries; publicApiActivitiesRead.test (4); Engage build order E28c.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: Close E28's own finding: what a tool writes through the API should be readable back with a read key, like every other v1 resource.
- why-this-problem-exists: A warehouse or CRM reading EloState through the API couldn't see the emails and meetings logged on deals, or the reply facts the warnings now use.
- record-consulted: readResource handles every v1 GET: read-key auth, company pin, paging, api_usage. The API reference drift test requires every route method listed.
- conflicts-with-framework: NONE.
- ambiguities: ref_hash stays inside (it identifies nothing useful outside and isn't needed to read).

## FOUR-LAYER
1. build-structure: one more branch in readResource, same shape as the others.
2. operational-effect: read key → {id, dealId, kind, occurredAt, source, loggedAt}; failed read 500; no key 401.
3. composition: deals read now carries the same reply/meeting facts dealRisk uses, so an outside report can agree with the board.
4. UI: listed in Settings → API keys reference.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-06T02:07:32Z",
    "why_it_governs": "Understand first: read readResource's pattern and the reference drift test before adding a resource.",
    "how_this_build_will_embody_it": "publicApiRead.ts, apiReference.test."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-06T02:07:32Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at, after started_at."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-06T02:07:32Z",
    "why_it_governs": "Outside view: a tool that writes activities expects to read them back with the same company's read key.",
    "how_this_build_will_embody_it": "why."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-06T02:07:32Z",
    "why_it_governs": "Holistic: the deals read gains two fields; nothing removed, so existing consumers keep working.",
    "how_this_build_will_embody_it": "deals branch."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-06T02:07:32Z",
    "why_it_governs": "Traced an integrator's flow: log with an activities key, read back with a read key, reconcile with deals' last reply.",
    "how_this_build_will_embody_it": "tests."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-06T02:07:32Z",
    "why_it_governs": "Proactive: no hash leaves; a failed read is a 500.",
    "how_this_build_will_embody_it": "tests."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-06T02:07:32Z",
    "why_it_governs": "No external config; no migration.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-06T02:07:32Z",
    "why_it_governs": "Ground-up: schema, library, routes, screens.",
    "how_this_build_will_embody_it": "Order of the build."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-06T02:07:32Z",
    "why_it_governs": "The company pin and scope come from authenticateApiKey's verdict, consumed.",
    "how_this_build_will_embody_it": "readResource."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-12-06T02:07:32Z",
    "why_it_governs": "Read-only: the endpoint serves appended rows as they are.",
    "how_this_build_will_embody_it": "publicApiRead.ts."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-06T02:07:32Z",
    "why_it_governs": "Serves facts with no customer words; erasure unchanged.",
    "how_this_build_will_embody_it": "0438 header."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-06T02:07:32Z",
    "why_it_governs": "No problem surfaced by the System.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-06T02:07:32Z",
    "why_it_governs": "Not a System suggestion surface; a recorded fact from the customer's own tool.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-06T02:07:32Z",
    "why_it_governs": "A failed read is a 500, never an empty list.",
    "how_this_build_will_embody_it": "test."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-06T02:07:32Z",
    "why_it_governs": "The read API exposes the same reply and meeting facts the warnings measure from, so an outside report can't count quiet differently.",
    "how_this_build_will_embody_it": "deals branch."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-12-06T02:07:32Z",
    "why_it_governs": "Checklist run; no founder decision needed.",
    "how_this_build_will_embody_it": "Same scope pattern."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-06T02:07:32Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-06T02:07:32Z",
    "why_it_governs": "Citations require a session read.",
    "how_this_build_will_embody_it": "Every § and A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-06T02:07:32Z",
    "why_it_governs": "The opt-out and flow-use rules are code with tests that fail without them.",
    "how_this_build_will_embody_it": "Mutation checks in commands."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-06T02:07:32Z",
    "why_it_governs": "Reachable: listed in the reference shown where keys are made.",
    "how_this_build_will_embody_it": "apiReference."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-06T02:07:32Z",
    "why_it_governs": "'Verified' means npm run check, named.",
    "how_this_build_will_embody_it": "Ran npm run check before commit."
  },
  {
    "id": "A35",
    "source_file": "ThinkerThinker.md",
    "line_range": "900-919",
    "read_at": "2026-12-06T02:07:32Z",
    "why_it_governs": "Named the reliance: readResource's existing pattern for paging and usage.",
    "how_this_build_will_embody_it": "build-structure."
  },
  {
    "id": "A39",
    "source_file": "ThinkerThinker.md",
    "line_range": "1026-1041",
    "read_at": "2026-12-06T02:07:32Z",
    "why_it_governs": "Not an AI surface; no text from either party is stored.",
    "how_this_build_will_embody_it": "None."
  }
]
```
