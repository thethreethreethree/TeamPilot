---
started_at: 2026-12-06T01:23:29Z
trigger: Gap recheck 2026-12-03 (docs/audits/2026-12-03-gap-recheck.md:93): F24.6 Sharing a personal flow STILL OPEN | engage/flows/route.ts. Gap scan 2026-11-30:305: Company/personal/shared flows PARTIAL — no sharing a personal flow.
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - Shared flows: a rep shares a personal flow with teammates, who can put their own deals' people through it

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: 0436 engage_flow_shares (append-only) + current view + rss_flow_shared_with_me + engage_flows_select extended; 0437 flows readable through a visible enrolment, enrolment insert needs a usable flow (rss_flow_usable_by_me); flows route GET lists usable flows with ownerId/sharedWith, POST {share,userId,shared}; RemoteEngage Flows: Share… picker, 'shared by X', 'Shared with …'; agent flow picker keeps company/own only; rls-audit allowlist; route.share.test.ts (9); RemoteEngage.shareFlow.render.test.tsx (2); Engage build order E27.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: Build toward Gong parity (founder goal); the gap recheck lists F24.6 as the open flows row. Gong is research only; own wording.
- why-this-problem-exists: A rep who built a working personal flow could only keep it to themselves or ask a manager to rebuild it as a company flow; teammates couldn't use it.
- record-consulted: 0377: engage_flows_select showed a personal flow only to its owner; the enrolment insert policy only asked that the flow be visible; the trigger asks live + same company. The enrolments route (step actions), today list and stats read a flow's steps through the caller's RLS. 0432 canUseFlow (agents) = company or the agent owner's own.
- conflicts-with-framework: NONE.
- ambiguities: Who may share: the owner only (a company flow is already everyone's). Unsharing keeps people already in the flow going, as retiring does. Agents don't use shared flows [INFERRED: an agent works for the company; a share is one person's permission] — stated in 0436 and on the picker's code comment.

## FOUR-LAYER
1. build-structure: one append-only table with a latest-row view, the same shape as deal_contacts; one definer function per decision (shared-with-me, usable-by-me) so policies don't recurse.
2. operational-effect: owner ticks a teammate → one row; teammate's list and the deal's enrol picker show the flow 'shared by X'; they can enrol their deal's contacts; untick → it leaves their list and new enrolments are refused, while people already in it still load and move (rolled-back live probes 0436 and 0437).
3. composition: found and fixed while tracing — after unsharing, the teammate's step buttons would have failed 'Couldn't load this flow' (steps read via RLS); same pre-existing gap for a manager viewing a rep's personal-flow enrolment. 0437 makes a flow readable through a visible enrolment, while the list and enrolment insert stay on usable flows. Agents and the public API unchanged.
4. UI: 'Share…' only on your own personal flows; checkbox per teammate (you're left out); 'Shared with Ana, Bo' line; 'shared by Ana' label; copy says only the owner can change or retire it and that stopping doesn't take people out.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-06T01:30:42Z",
    "why_it_governs": "Understand first: read how enrolments and step actions read a flow before letting visibility change.",
    "how_this_build_will_embody_it": "0377 policies, enrolments route line 82."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-06T01:30:42Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at, after started_at."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-06T01:30:42Z",
    "why_it_governs": "Outside view: a teammate who used a shared flow must not have their queue break when the owner stops sharing.",
    "how_this_build_will_embody_it": "0437."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-06T01:30:42Z",
    "why_it_governs": "Holistic: agents (canUseFlow), public API (company flows only), stats and today list traced; agents and API unchanged.",
    "how_this_build_will_embody_it": "Route + picker filter."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-06T01:30:42Z",
    "why_it_governs": "Four layers checked; composition gap found and fixed.",
    "how_this_build_will_embody_it": "layers 3."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-06T01:30:42Z",
    "why_it_governs": "Proactive: the manager-can't-read-steps gap surfaced and closed.",
    "how_this_build_will_embody_it": "findings (1)."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-06T01:30:42Z",
    "why_it_governs": "No external config; both migrations applied and probed live.",
    "how_this_build_will_embody_it": "db:apply, probes."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-06T01:30:42Z",
    "why_it_governs": "Ground-up: schema, library, routes, screens.",
    "how_this_build_will_embody_it": "Order of the build."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-06T01:30:42Z",
    "why_it_governs": "Enrolment insert consumes rss_flow_usable_by_me; the list filter mirrors it with a comment and branch tests.",
    "how_this_build_will_embody_it": "findings (2)."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-12-06T01:30:42Z",
    "why_it_governs": "Shares are appended; stopping is a new row.",
    "how_this_build_will_embody_it": "no_update/no_delete rules."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-06T01:30:42Z",
    "why_it_governs": "No customer data in shares; erasure untouched.",
    "how_this_build_will_embody_it": "0436 header."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-06T01:30:42Z",
    "why_it_governs": "No problem surfaced by the System.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-06T01:30:42Z",
    "why_it_governs": "Not a System suggestion surface; a recorded fact from the customer's own tool.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-06T01:30:42Z",
    "why_it_governs": "A failed shares read is a 500, never 'shared with nobody'.",
    "how_this_build_will_embody_it": "route test."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-06T01:30:42Z",
    "why_it_governs": "No measurement changed; stats read flows as before.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-12-06T01:30:42Z",
    "why_it_governs": "Checklist run; no founder decision needed (record answers who may share).",
    "how_this_build_will_embody_it": "ambiguities."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-06T01:30:42Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-06T01:30:42Z",
    "why_it_governs": "Citations require a session read.",
    "how_this_build_will_embody_it": "Every § and A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-06T01:30:42Z",
    "why_it_governs": "The opt-out and flow-use rules are code with tests that fail without them.",
    "how_this_build_will_embody_it": "Mutation checks in commands."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-06T01:30:42Z",
    "why_it_governs": "Schema-complete is not built: the share is reachable from the Flows tab and the teammate sees it where they enrol.",
    "how_this_build_will_embody_it": "Render test + enrol picker."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-06T01:30:42Z",
    "why_it_governs": "'Verified' means npm run check, named.",
    "how_this_build_will_embody_it": "Ran npm run check before commit."
  },
  {
    "id": "A35",
    "source_file": "ThinkerThinker.md",
    "line_range": "900-919",
    "read_at": "2026-12-06T01:30:42Z",
    "why_it_governs": "Named the reliance: the recursion rule of Postgres policies shaped 0437's definer function.",
    "how_this_build_will_embody_it": "0437 header."
  },
  {
    "id": "A39",
    "source_file": "ThinkerThinker.md",
    "line_range": "1026-1041",
    "read_at": "2026-12-06T01:30:42Z",
    "why_it_governs": "Not an AI surface; no multi-party text.",
    "how_this_build_will_embody_it": "None."
  }
]
```
