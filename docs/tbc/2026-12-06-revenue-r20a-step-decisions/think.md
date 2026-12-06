---
started_at: 2026-12-06T06:31:29Z
trigger: Revenue menu line 20 (AI-suggested deal updates, Gong F20.4, 'accepted or not') PARTIAL: a declined suggestion isn't recorded.
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - A brief's next steps keep what was decided on them: added as a to-do, or not doing (undoable)

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: Migration 0444 deal_step_decisions (append-only; brief_id, step, added|declined|reopened, task_id for added; no text; select = deal visible; insert through the caller's client: own company and id, a deal and brief they can see, for 'added' a to-do linked to that deal; no FK on brief_id/task_id, explained). dealSteps.ts: allowedStep/replaySteps (open->added|declined, declined->reopened, added final) and readStepDecisions (paged, caller's client). Brief readers return the brief id; the brief route returns briefId and steps (null on a failed read). New POST /prospects/:pid/brief/steps (current brief only, step in range, rule checked, RLS 403). DealBrief: Add as to-do records 'added' with the new to-do's id; 'Not doing' with Undo; a failed decisions read is said and offers no buttons. Deal panel post() passes the response to an optional callback for the to-do id. rls-audit allowlists update/delete as append-only.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: A23: close PARTIAL rows that need no founder decision.
- why-this-problem-exists: Two gaps: 'Added' lived only in the browser, so after a reload the same step offered 'Add as to-do' again (a duplicate to-do one click away); and a suggestion the rep chose not to act on left no trace, so a manager couldn't see which AI suggestions were declined - the 'accepted or not' half of F20.4.
- record-consulted: 0374 deal_briefs (one brief per basis, erased with the calls), 0411's select rule (a brief is readable only when every call in its basis is), the deal route's 'todo' action (returns taskId), DealBrief.tsx's local 'added' Set.
- conflicts-with-framework: NONE.
- ambiguities: Who may decide: anyone who can see the deal, matching who may add a to-do on it today [OBSERVED: the todo action checks only that the caller can see the deal]. A decision belongs to one brief: a fresh brief (new calls) starts undecided, because its steps are new text [INFERRED: steps are positions in that brief]. The brief still reads the 5 newest calls, not 'this and last week's' - the line stays PARTIAL for that.

## FOUR-LAYER
1. build-structure: one append-only table, one pure rule, one route; no text stored.
2. operational-effect: migration applied (verify:live 36/36). Live rolled-back probe as signed-in users on made-up rows: the deal's rep declines (1 row) and adds with the deal's own to-do (1 row); refused - another deal's to-do, writing as someone else, another deal's brief, 'added' without a to-do, a same-company non-manager writing; the non-manager reads 0; update and delete change 0 rows [OBSERVED].
3. composition: the to-do is still created by the deal route (Tasks, reminders unchanged); the decision is recorded after; a decision that fails to record is said. Account briefs have no to-dos and are unchanged.
4. UI: per step 'Add as to-do' and 'Not doing'; then 'Added as a to-do' or 'Not doing - date' with Undo.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-06T06:39:52Z",
    "why_it_governs": "Understand first: read 0374, 0411's select rule, the todo action and DealBrief's local state before designing, which showed the duplicate-to-do gap as well as the missing declines.",
    "how_this_build_will_embody_it": "0374, 0411, prospects/[pid]/route.ts, DealBrief.tsx."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-06T06:39:52Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at, after started_at."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-06T06:39:52Z",
    "why_it_governs": "Outside view: a manager reviewing AI suggestions wants to know which were acted on and which the rep rejected; a list that forgets both on reload tells them nothing.",
    "how_this_build_will_embody_it": "why."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-06T06:39:52Z",
    "why_it_governs": "Holistic: the to-do path is unchanged; the brief readers gain an id their other callers ignore (dry-run, agents, MCP); account briefs untouched.",
    "how_this_build_will_embody_it": "typecheck + tests."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-06T06:39:52Z",
    "why_it_governs": "Traced: brief -> Add as to-do -> to-do appears on the deal and in Tasks -> step reads 'Added as a to-do' after reload; Not doing -> 'Not doing - date' -> Undo -> open again.",
    "how_this_build_will_embody_it": "render tests."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-06T06:39:52Z",
    "why_it_governs": "Thought first about what reload would show, which found the duplicate-to-do gap beside the missing declines; both closed by the same record.",
    "how_this_build_will_embody_it": "why."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-06T06:39:52Z",
    "why_it_governs": "No outside setting: a migration applied and verified live.",
    "how_this_build_will_embody_it": "verify:live."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-06T06:39:52Z",
    "why_it_governs": "Not an audit build: one new table at the data layer with its RLS proved live.",
    "how_this_build_will_embody_it": "probe."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-06T06:39:52Z",
    "why_it_governs": "One rule decides which decision may follow which (allowedStep); the route checks it and the replay applies the same table, so a forbidden row can never change a step's state.",
    "how_this_build_will_embody_it": "dealSteps.ts."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-12-06T06:39:52Z",
    "why_it_governs": "Append-only: a decision is changed only by appending a newer one (reopened); no update or delete, proved live (0 rows).",
    "how_this_build_will_embody_it": "0444, probe."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-06T06:39:52Z",
    "why_it_governs": "No text is stored - only a step's position and who decided - so erasure, which deletes the brief's words, has nothing to remove here.",
    "how_this_build_will_embody_it": "0444 header."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-06T06:39:52Z",
    "why_it_governs": "No problem surfaced by the System.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-06T06:39:52Z",
    "why_it_governs": "The AI suggests; the person decides, and their decision is kept. Nothing is added or declined without a click.",
    "how_this_build_will_embody_it": "DealBrief.tsx."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-06T06:39:52Z",
    "why_it_governs": "Honest state: a failed decisions read is said and offers no buttons, never shown as 'nothing decided'.",
    "how_this_build_will_embody_it": "brief route test."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-06T06:39:52Z",
    "why_it_governs": "No metric changes yet: decisions are recorded, not yet counted anywhere.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-12-06T06:39:52Z",
    "why_it_governs": "Checklist run; no founder decision needed.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-06T06:39:52Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-06T06:39:52Z",
    "why_it_governs": "Citations require a session read.",
    "how_this_build_will_embody_it": "Every § and A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-06T06:39:52Z",
    "why_it_governs": "Each rule fails a test when removed: 8 of 8 mutations caught.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-06T06:39:52Z",
    "why_it_governs": "Reachable: every deal panel's Brief tab with a written brief.",
    "how_this_build_will_embody_it": "RemotePipeline.tsx."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-06T06:39:52Z",
    "why_it_governs": "'Verified' means npm run check, named.",
    "how_this_build_will_embody_it": "Ran npm run check before commit."
  },
  {
    "id": "A35",
    "source_file": "ThinkerThinker.md",
    "line_range": "900-919",
    "read_at": "2026-12-06T06:39:52Z",
    "why_it_governs": "Named the reliance: 0444's insert policy (with 0411's brief visibility and the task link) decides who may record what; probed live as the rep and a non-manager.",
    "how_this_build_will_embody_it": "probe."
  },
  {
    "id": "A39",
    "source_file": "ThinkerThinker.md",
    "line_range": "1026-1041",
    "read_at": "2026-12-06T06:39:52Z",
    "why_it_governs": "Not an AI surface change: records people's decisions on AI output; no model call added.",
    "how_this_build_will_embody_it": "None."
  }
]
```
