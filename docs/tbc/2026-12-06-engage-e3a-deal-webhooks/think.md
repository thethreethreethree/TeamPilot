---
started_at: 2026-12-06T07:08:52Z
trigger: Engage menu line 13 (E3, Gong F31.8) PARTIAL: deal.closed and agent.ran only - no stage-change or new-deal event.
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - Webhooks for pipeline deals: deal.created and deal.stage_changed

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: Migration 0445: the endpoint and delivery event checks gain deal.created and deal.stage_changed; a key check pins their payloads (ids, stage, status, times; no name); trigger rss_webhook_on_deal_created (after insert on remote_prospects) and rss_webhook_on_deal_stage (after insert of a 'stage' event that actually changes status or stage name, with the previous stage as from). Failures are swallowed with a warning, as 0286 does. App: WEBHOOK_EVENTS and the settings labels. Test: webhookEvents.sql.test.ts (app list == database lists both ways; payload keys == key check; no name).
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: A23: close PARTIAL rows that need no founder decision.
- why-this-problem-exists: A company keeping its CRM in step through webhooks heard nothing when a pipeline deal was added or moved stage (deal.closed is the door pitch sold), so the CRM drifted from the board.
- record-consulted: 0286 rss_webhook_enqueue (queues only for active endpoints taking the event) and its swallow-on-failure trigger pattern; 0330's ids-only payload check; 0379's latest event lists; the send job (send-cron) sends stored payloads as they are except call.to_crm.
- conflicts-with-framework: NONE.
- ambiguities: A won/lost move is a stage change (status won/lost), not deal.closed, which stays the door-pitch event [OBSERVED: 0286 defines deal.closed on coaching_sessions]. Stage names are the company's own words, sent as stored; deal names are never sent [INFERRED: a deal name is often the customer's name].

## FOUR-LAYER
1. build-structure: two triggers on existing append-only writes; a payload key check; one list in the app tested against the database's.
2. operational-effect: applied (db:apply, verify:live 36/36). Rolled-back live probe on made-up rows: an endpoint taking both events got deal.created, then deal.stage_changed (open/Discovery, no from), nothing for the same stage saved again, then deal.stage_changed won from open/Discovery; payload keys as pinned; a company with no such endpoint queued nothing; a deal event carrying a name is refused (23514) [OBSERVED]. Production sends nothing yet: /api/health webhooks=false (RSS_WEBHOOK_SIGNING_SECRET unset) - deliveries queue until the founder sets it [OBSERVED].
3. composition: deal writes are never blocked by a webhook failure; other events unchanged.
4. UI: two more choices in Settings - Webhooks.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-06T07:26:43Z",
    "why_it_governs": "Understand first: read 0286's enqueue and trigger pattern, 0330's payload check and the send job before building, which showed stored payloads go out as they are, so the key check is the guard.",
    "how_this_build_will_embody_it": "0286, 0330, send-cron route."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-06T07:26:43Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at, after started_at."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-06T07:26:43Z",
    "why_it_governs": "Outside view: a CRM sync built on webhooks expects 'deal created' and 'stage changed' first; without them it is blind to the pipeline.",
    "how_this_build_will_embody_it": "why."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-06T07:26:43Z",
    "why_it_governs": "Holistic: the triggers swallow their own failures, so a deal or stage write never fails because of a webhook; existing events are untouched.",
    "how_this_build_will_embody_it": "0445."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-06T07:26:43Z",
    "why_it_governs": "Traced: admin ticks 'A pipeline deal changes stage' -> a rep moves a deal to won -> one delivery queued with from and to -> sent signed by the cron once the secret is set.",
    "how_this_build_will_embody_it": "probe."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-06T07:26:43Z",
    "why_it_governs": "Thought first about duplicates: saving the same stage again would spam the CRM, so the trigger compares with the previous stage event.",
    "how_this_build_will_embody_it": "probe."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-06T07:26:43Z",
    "why_it_governs": "Depends on RSS_WEBHOOK_SIGNING_SECRET in Vercel: unset in production (webhooks=false), documented and flagged to the founder; deliveries queue meanwhile.",
    "how_this_build_will_embody_it": "/api/health."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-06T07:26:43Z",
    "why_it_governs": "Not an audit build: two triggers at the data layer with a key check.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-06T07:26:43Z",
    "why_it_governs": "One list of events in the app, tested both ways against the database's checks, so the two can't drift.",
    "how_this_build_will_embody_it": "webhookEvents.sql.test.ts."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-12-06T07:26:43Z",
    "why_it_governs": "Deliveries are queued rows; the triggers fire on append-only inserts and change nothing else.",
    "how_this_build_will_embody_it": "0445."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-06T07:26:43Z",
    "why_it_governs": "Payloads carry no names or customer words (a check refuses a name), so erasure needs nothing new.",
    "how_this_build_will_embody_it": "probe nameKey refused."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-06T07:26:43Z",
    "why_it_governs": "No problem surfaced by the System.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-06T07:26:43Z",
    "why_it_governs": "Not a suggestion surface: a company opts its own endpoint into the events.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-06T07:26:43Z",
    "why_it_governs": "Honest state: the report says production queues but doesn't send until the secret is set.",
    "how_this_build_will_embody_it": "/api/health."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-06T07:26:43Z",
    "why_it_governs": "No metric changes: notifications to the company's own systems only.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-12-06T07:26:43Z",
    "why_it_governs": "Checklist run; no founder decision needed.",
    "how_this_build_will_embody_it": "Same scope pattern."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-06T07:26:43Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-06T07:26:43Z",
    "why_it_governs": "Citations require a session read.",
    "how_this_build_will_embody_it": "Every § and A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-06T07:26:43Z",
    "why_it_governs": "Each rule fails a test when removed: 4 of 4 after one survivor led to a bounded check.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-06T07:26:43Z",
    "why_it_governs": "Reachable: Settings - Webhooks lists the two events for any admin.",
    "how_this_build_will_embody_it": "ProtectionSettings.tsx."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-06T07:26:43Z",
    "why_it_governs": "'Verified' means npm run check, named.",
    "how_this_build_will_embody_it": "Ran npm run check before commit."
  },
  {
    "id": "A35",
    "source_file": "ThinkerThinker.md",
    "line_range": "900-919",
    "read_at": "2026-12-06T07:26:43Z",
    "why_it_governs": "Named the reliance: rss_webhook_enqueue's active-endpoint filter decides who is sent anything, and the signing secret decides whether anything leaves.",
    "how_this_build_will_embody_it": "0286, /api/health."
  },
  {
    "id": "A39",
    "source_file": "ThinkerThinker.md",
    "line_range": "1026-1041",
    "read_at": "2026-12-06T07:26:43Z",
    "why_it_governs": "Not an AI surface: database triggers with no model call, so no AI output to check.",
    "how_this_build_will_embody_it": "None."
  }
]
```
