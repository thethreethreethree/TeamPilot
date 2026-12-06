---
started_at: 2026-12-06T03:49:40Z
trigger: Composition audit after E28/E29 (this session): a reply logged by a CRM clears 'gone quiet' on the deal, but the deal's flow steps on Today kept asking for the next follow-up as if no one had answered.
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - A reply logged on the deal shows on its flow steps

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: today.ts: deals read adds last_reply_at; TodayItem.replyLoggedAt = the deal's last reply/meeting when later than the enrolment's last action (start or any activity) and the flow isn't over; RemoteEngage StepCard amber line pointing at 'They replied'; tests today.reply (2), render (+1); Engage build order E34.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: Keep Engage consistent with E28/E29: the same reply that stops 'gone quiet' should reach the rep working the flow.
- why-this-problem-exists: A rep could send a 'just following up' email to a customer who replied yesterday — the record knew, the step didn't say.
- record-consulted: 0439 last_reply_at = newest email_received / message_received / meeting_held on the deal. deal_activities carry no contact, so a reply can't be tied to one enrolled person. The fixed rule ends an enrolment on 'replied' (flows.ts applyAction); the step already has a 'They replied' button.
- conflicts-with-framework: NONE.
- ambiguities: Not acted on automatically: the reply is per deal, and a deal can have several people in flows [OBSERVED: no contact on deal_activities]. A meeting held is included, as in 0439.

## FOUR-LAYER
1. build-structure: one more column in a read Today already does; one derived field.
2. operational-effect: reply logged after the last step done → the step says so with the time; earlier replies don't.
3. composition: the same fact (0439) drives the deal warning and now the flow step.
4. UI: one amber line above the email/call controls.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-06T03:51:57Z",
    "why_it_governs": "Understand first: confirmed deal_activities have no contact, so a reply can't be tied to one enrolment before deciding not to auto-end flows.",
    "how_this_build_will_embody_it": "0438."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-06T03:51:57Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at, after started_at."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-06T03:51:57Z",
    "why_it_governs": "Outside view: a customer who replied and then gets 'just following up' sees a team that doesn't read its own mail.",
    "how_this_build_will_embody_it": "why."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-06T03:51:57Z",
    "why_it_governs": "Holistic: one more column; existing items gain a field; replay and actions unchanged.",
    "how_this_build_will_embody_it": "today.ts."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-06T03:51:57Z",
    "why_it_governs": "Traced: CRM logs the reply; rep opens Today, sees the line, taps They replied; the flow ends by the fixed rule.",
    "how_this_build_will_embody_it": "render + replay."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-06T03:51:57Z",
    "why_it_governs": "Found by auditing what E28/E29 changed against every place that reasons about 'no reply yet'.",
    "how_this_build_will_embody_it": "trigger."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-06T03:51:57Z",
    "why_it_governs": "No external config beyond the CRM keys E28 already uses.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-06T03:51:57Z",
    "why_it_governs": "Ground-up: schema, library, routes, screens.",
    "how_this_build_will_embody_it": "Order of the build."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-06T03:51:57Z",
    "why_it_governs": "The reply fact is the view's column (0439), consumed, not recomputed from activities here.",
    "how_this_build_will_embody_it": "last_reply_at."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-12-06T03:51:57Z",
    "why_it_governs": "Read-only; nothing appended until the rep acts.",
    "how_this_build_will_embody_it": "today.ts."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-06T03:51:57Z",
    "why_it_governs": "No personal data added: a time only.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-06T03:51:57Z",
    "why_it_governs": "No problem surfaced by the System.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-06T03:51:57Z",
    "why_it_governs": "Guide, don't overtake: the System says what was logged; the rep decides whether it ends the flow.",
    "how_this_build_will_embody_it": "StepCard."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-06T03:51:57Z",
    "why_it_governs": "Shown only when the record has a reply after the last action; no reply is never shown as one.",
    "how_this_build_will_embody_it": "tests."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-06T03:51:57Z",
    "why_it_governs": "No metric changes: replies are still counted from the rep's 'They replied'.",
    "how_this_build_will_embody_it": "engageStats."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-12-06T03:51:57Z",
    "why_it_governs": "Checklist run; no founder decision needed.",
    "how_this_build_will_embody_it": "Same scope pattern."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-06T03:51:57Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-06T03:51:57Z",
    "why_it_governs": "Citations require a session read.",
    "how_this_build_will_embody_it": "Every § and A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-06T03:51:57Z",
    "why_it_governs": "Each rule fails a test when removed (mutations).",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-06T03:51:57Z",
    "why_it_governs": "Reachable: the button sits on every due email step on Today.",
    "how_this_build_will_embody_it": "StepCard."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-06T03:51:57Z",
    "why_it_governs": "'Verified' means npm run check, named.",
    "how_this_build_will_embody_it": "Ran npm run check before commit."
  },
  {
    "id": "A35",
    "source_file": "ThinkerThinker.md",
    "line_range": "900-919",
    "read_at": "2026-12-06T03:51:57Z",
    "why_it_governs": "Named the reliance: 0439's last_reply_at includes meetings held, so the line says 'reply or meeting'.",
    "how_this_build_will_embody_it": "0439."
  },
  {
    "id": "A39",
    "source_file": "ThinkerThinker.md",
    "line_range": "1026-1041",
    "read_at": "2026-12-06T03:51:57Z",
    "why_it_governs": "Not an AI surface: the line shows a stored time to the rep; no model reads it, so no speaker attribution is involved.",
    "how_this_build_will_embody_it": "StepCard."
  }
]
```
