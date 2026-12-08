---
started_at: 2026-12-08T02:29:46Z
trigger: Founder picker 2026-12-08 'Move whole deal (Recommended)' (revenue plan R13; Gong F26.3 admin reassign).
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - An admin can move a deal to another rep; its open to-dos, flow steps and visibility follow

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: 0457: deal_rep_moves (append-only), rss_deal_rep(id, opener) as the one source of a deal's current rep, rss_move_deal (as the signed-in admin: admin + tree + MFA; moves open to-dos, records the move, re-records a split naming the old rep). Policies, remote_prospects_current and three functions switched to the current rep. Four routes read the view; Engage Today works steps by the deal's current rep; POST {action:'move'}; GET returns moves; DealMove/DealMoves on the deal panel.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: Founder picker 'Move whole deal (Recommended)', 2026-12-08.
- why-this-problem-exists: remote_prospects.rep_id is set once and never changes, so a deal could not change hands: a leaver's deals were stuck with them and invisible to whoever took over.
- record-consulted: Survey in docs/audits/2026-12-08-deal-move-design.md: rmm_prospects_select, rmm_pcalls_insert, deal_splits_insert, deal_element_notes_insert, the view and three functions read rep_id; 14 other policies inherit the deal's visibility.
- conflicts-with-framework: NONE.
- ambiguities: engage_enrolments.rep_id stays 'enrolled under' (Engage stats and the public API's repId keep it); who works a step is the deal's current rep. Past warning snapshots stay with the old rep. Moving all of a leaver's deals at once is not built.

## FOUR-LAYER
1. build-structure: one function derives the current rep; the opener column is never edited (§3.1).\n2. operational-effect: after a move the new rep sees the deal, links calls, gets its open to-dos and flow steps; the old rep loses it.\n3. composition: split stays valid (rep always an owner); forecast/boards read the view, so they follow.\n4. UI: 'Move to another rep' for admins with a rep picker; Activity shows 'Moved from A to B by C'.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-08T02:29:47Z",
    "why_it_governs": "Surveyed every policy, view and function that reads a deal's rep before writing 0457.",
    "how_this_build_will_embody_it": "record."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-08T02:29:47Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at and compared byte-for-byte with HEAD."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-08T02:29:47Z",
    "why_it_governs": "Outside view: a new rep takes over a leaver's deal and finds it invisible, its to-dos still assigned to someone gone.",
    "how_this_build_will_embody_it": "why."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-08T02:29:47Z",
    "why_it_governs": "Holistic: every rule that reads the rep goes through rss_deal_rep, so visibility, linking, splits and the view cannot disagree.",
    "how_this_build_will_embody_it": "layers."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-08T02:29:47Z",
    "why_it_governs": "Admin flow: open the deal, Move to another rep, pick the rep; the panel reloads and Activity shows the move.",
    "how_this_build_will_embody_it": "layers."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-08T02:29:47Z",
    "why_it_governs": "Searched the adjacent surfaces a move touches (Engage Today, splits, the public API, agents) and fixed Today's worker.",
    "how_this_build_will_embody_it": "trigger."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-08T02:29:47Z",
    "why_it_governs": "No external config; 0457 must be applied to production with db:apply before the button works there.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-08T02:29:47Z",
    "why_it_governs": "Ground-up: started at the database rules (policies, view, functions) before routes and screens.",
    "how_this_build_will_embody_it": "trigger."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-08T02:29:47Z",
    "why_it_governs": "One authority: rss_deal_rep gives the current rep and rss_move_deal decides who may move; the route maps its verdict, the screen hint mirrors isSalesCoachManager.",
    "how_this_build_will_embody_it": "record."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-12-08T02:29:47Z",
    "why_it_governs": "Append-only: the opener column is never edited; a move is a new deal_rep_moves row and the rep is derived from it.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-08T02:29:47Z",
    "why_it_governs": "Erasure unaffected, verdict: deal_rep_moves holds ids only, so there is nothing personal to erase.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-08T02:29:47Z",
    "why_it_governs": "Understanding gate unaffected, verdict: no problem surfacing changes.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-08T02:29:47Z",
    "why_it_governs": "Guide-don't-overtake unaffected, verdict: an admin's explicit action, no AI.",
    "how_this_build_will_embody_it": "layers."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-08T02:29:47Z",
    "why_it_governs": "Control window unaffected, verdict: no AI is called.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-08T02:29:47Z",
    "why_it_governs": "Measurement unaffected: past calls and scores stay credited to the rep who made them.",
    "how_this_build_will_embody_it": "ambiguities."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-12-08T02:29:47Z",
    "why_it_governs": "Checklist run; the founder picker decided the scope; no new decision needed.",
    "how_this_build_will_embody_it": "request."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-08T02:29:47Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-08T02:29:47Z",
    "why_it_governs": "Citations require a session read; every cited § and A is in this manifest.",
    "how_this_build_will_embody_it": "Every § and A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-08T02:29:47Z",
    "why_it_governs": "Six 0457 mutants run; five killed, one equivalent (the table check refuses it); a Today mutant killed.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-08T02:29:47Z",
    "why_it_governs": "Reachable: these tests run in npm run check and CI.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-08T02:29:47Z",
    "why_it_governs": "'Verified' means the named commands with exit codes.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A35",
    "source_file": "ThinkerThinker.md",
    "line_range": "900-919",
    "read_at": "2026-12-08T02:29:47Z",
    "why_it_governs": "Named the reliance: rss_tree_allows already requires a manager when a company has a tree, so the admin check matters only without one.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A39",
    "source_file": "ThinkerThinker.md",
    "line_range": "1026-1041",
    "read_at": "2026-12-08T02:29:47Z",
    "why_it_governs": "AI surface: agents already read the view, so an agent acting on a moved deal acts for the new rep; no prompt change.",
    "how_this_build_will_embody_it": "scope."
  }
]
```
