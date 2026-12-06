---
started_at: 2026-12-06T01:33:26Z
trigger: Gap recheck 2026-12-03 (docs/audits/2026-12-03-gap-recheck.md:27): F4.7 Digital interactions STILL OPEN | v1 POST routes are calls and finalize only. Gap scan 2026-11-30:89: POST /api/v1/activities (new write scope) into account/deal timeline.
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - Digital interactions: outside tools log emails, messages and meetings on a deal; the account timeline shows them

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: 0438 deal_activities (append-only, facts only, hashed external id, same-company trigger, deal RLS read, no insert policy) + api_keys scope 'activities'; publicApiActivities.ts; POST /api/v1/activities; publicApi scope type; api-keys route enum; ApiKeysPanel checkbox, copy, label; apiReference entry; accounts.ts accountDetail reads activities; RemoteAccount timeline item + 'Emails & messages' filter; rls-audit allowlist; tests: publicApiActivities (8), accountDetail.activities (2), RemoteAccount.activities.render (1); Engage build order E28.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: Build toward Gong parity (founder goal). Same narrow, off-by-default scope pattern as upload/flows/meetings [INFERRED: same decision shape as founder picker 2026-11-27].
- why-this-problem-exists: Emails and messages with a customer happen in other tools; the account timeline showed only calls, deal changes and to-dos, so a deal with live email traffic looked silent.
- record-consulted: Account timeline = accountDetail (accounts.ts): calls, remote_prospect_events (stage/amount/close_date/next_call), tasks. v1 write routes: calls (upload), flows, meetings. Erasure keeps remote_prospects rows and deletes name/organization events (0424/0427/0428 bodies), so a facts-only table keyed to the deal has nothing personal to erase.
- conflicts-with-framework: NONE.
- ambiguities: No subject, body or participant is accepted [INFERRED: storing customer words would put new personal data outside the erasure functions (§3.1.1); facts give recency and volume without it]. External ids are hashed because message ids can contain addresses. Deal risk ('gone quiet') still counts calls only — not changed here (finding 1).

## FOUR-LAYER
1. build-structure: one append-only table, the meetings pattern for the endpoint, timeline as one more item kind.
2. operational-effect: {dealId, kind, occurredAt, source, externalId?} → 201; repeat externalId → 200 duplicate; subject/body, bad kind/time/tool, >1 day ahead → 400; other company's deal → 404; failed read → 500, nothing written. Live probe (rolled back): constraints, same-company maker, unique hash, append-only, RLS read by the deal's rep only, signed-in insert refused, scope accepted.
3. composition: shows on the account timeline with its deal and tool, filterable, linking to the deal; deal risk, agents and the public read API unchanged (findings).
4. UI: 'Also logs emails and messages' when making a key; copy says what is and isn't stored; 'Emails & messages' chip; mail icon; 'Email received · Renewal · from HubSpot'.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-06T01:36:42Z",
    "why_it_governs": "Understand first: read how the account timeline is built and what erasure removes before choosing what to store.",
    "how_this_build_will_embody_it": "accounts.ts accountDetail; erasure bodies."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-06T01:36:42Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at, after started_at."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-06T01:36:42Z",
    "why_it_governs": "Outside view: a manager reading an account with live email traffic shouldn't see it as silent.",
    "how_this_build_will_embody_it": "Timeline item."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-06T01:36:42Z",
    "why_it_governs": "Holistic: other v1 routes, the API reference drift test and the key panel all extended; risk/agents unchanged and said so.",
    "how_this_build_will_embody_it": "findings."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-06T01:36:42Z",
    "why_it_governs": "Traced the manager's workflow after a sync logs an email: they open the account, see it on the timeline with its deal and tool, filter to it, and click through to the deal.",
    "how_this_build_will_embody_it": "layers 3, render test."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-06T01:36:42Z",
    "why_it_governs": "Proactive: dedupe by hashed id; words refused, not silently dropped; failed read is 500.",
    "how_this_build_will_embody_it": "Tests."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-06T01:36:42Z",
    "why_it_governs": "No external config; migration applied and probed live.",
    "how_this_build_will_embody_it": "db:apply, probe."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-06T01:36:42Z",
    "why_it_governs": "Ground-up: schema, library, routes, screens.",
    "how_this_build_will_embody_it": "Order of the build."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-06T01:36:42Z",
    "why_it_governs": "The company pin and the scope check are the existing authenticateApiKey verdict, consumed.",
    "how_this_build_will_embody_it": "publicApiActivities.ts."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-12-06T01:36:42Z",
    "why_it_governs": "Activities are appended; never edited.",
    "how_this_build_will_embody_it": "DB rules, probe."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-06T01:36:42Z",
    "why_it_governs": "Facts only, hashed id: nothing personal to erase; erasure functions unchanged.",
    "how_this_build_will_embody_it": "0438 header."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-06T01:36:42Z",
    "why_it_governs": "No problem surfaced by the System.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-06T01:36:42Z",
    "why_it_governs": "Not a System suggestion surface; a recorded fact from the customer's own tool.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-06T01:36:42Z",
    "why_it_governs": "A failed read throws; the timeline never quietly drops them.",
    "how_this_build_will_embody_it": "accountDetail test."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-06T01:36:42Z",
    "why_it_governs": "No measurement changed; risk still counts calls (stated).",
    "how_this_build_will_embody_it": "findings (1)."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-12-06T01:36:42Z",
    "why_it_governs": "Checklist run; no founder decision needed.",
    "how_this_build_will_embody_it": "Same scope pattern."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-06T01:36:42Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-06T01:36:42Z",
    "why_it_governs": "Citations require a session read.",
    "how_this_build_will_embody_it": "Every § and A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-06T01:36:42Z",
    "why_it_governs": "The opt-out and flow-use rules are code with tests that fail without them.",
    "how_this_build_will_embody_it": "Mutation checks in commands."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-06T01:36:42Z",
    "why_it_governs": "Schema-complete is not built: the scope can be ticked, the endpoint is in the reference, and the timeline shows the rows.",
    "how_this_build_will_embody_it": "Panel, reference, render test."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-06T01:36:42Z",
    "why_it_governs": "'Verified' means npm run check, named.",
    "how_this_build_will_embody_it": "Ran npm run check before commit."
  },
  {
    "id": "A35",
    "source_file": "ThinkerThinker.md",
    "line_range": "900-919",
    "read_at": "2026-12-06T01:36:42Z",
    "why_it_governs": "Named the reliance: §3.1.1 decided the facts-only shape.",
    "how_this_build_will_embody_it": "ambiguities."
  },
  {
    "id": "A39",
    "source_file": "ThinkerThinker.md",
    "line_range": "1026-1041",
    "read_at": "2026-12-06T01:36:42Z",
    "why_it_governs": "Not an AI surface; no text from either party is stored.",
    "how_this_build_will_embody_it": "None."
  }
]
```
