---
started_at: 2026-12-07T23:02:19Z
trigger: Residual chat-ai-mark (OPEN.md, 2026-12-07): the coach's-help mark on chat messages was hidden from peers on screen only; both apps read chat_messages.ai_assisted for every message.
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - The coach's-help mark on chat messages reaches only its author and leaders, in messages and in events

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: Migration 0454: chat_ai_marks(topic), a security-definer function restating chat_messages' two read rules term for term, returns the ids whose mark this caller may see (author, live topic admin, non-removed company admin). The chat event trigger stops copying ai_assisted into events.payload; a restrictive read rule on events shows the 8 events already written with the flag only to the author and leaders. Website chats.ts and phone chat-api.ts read the verdict and select no ai_assisted; both read either PostgREST result shape. Phase B (revoking the column) waits for the next phone build.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: A23 standing goal; residual chat-ai-mark next-action.
- why-this-problem-exists: A rep's own reason for the rule is fear that peers see them as unable to answer without AI. A flag that reaches a peer's browser in the data breaks that promise whatever the screen hides, and the events copy let the whole company list who used the coach.
- record-consulted: 0010 (column, default false), 0012 (event trigger copies ai_assisted), 0103 (events company-readable), 0309 (mfa_required on every table), OPEN.md chat-ai-mark with the 2026-12-07 counts (8 of 314 messages). Production read-only probe 2026-12-08: 8 events with the flag, all chat.message_posted, newest 2026-07-01; no signal_sources row, view or function reads it from a payload.
- conflicts-with-framework: NONE.
- ambiguities: PostgREST's JSON shape for a set of uuids (bare strings or one-key rows) was not observed; both readers accept both. [ASSUMED either]

## FOUR-LAYER
1. build-structure: one verdict function (§2.2), consumed by both apps; the trigger stops writing the flag.\n2. operational-effect: author and leaders still see the mark; peers no longer receive it.\n3. composition: chat threads load exactly as before; a failed verdict hides marks and never blanks the thread.\n4. UI: unchanged.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-07T23:02:20Z",
    "why_it_governs": "Read the column, the trigger, the events read rule and both clients before deciding where the mark leaked; that read found the events copy, which the residual had not named.",
    "how_this_build_will_embody_it": "record."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-07T23:02:20Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at and compared byte-for-byte with HEAD."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-07T23:02:20Z",
    "why_it_governs": "Outside view: the screen-only rule looked closed to anyone reading the UI code, but a peer's network tab showed the flag; the events table showed it to people outside the topic.",
    "how_this_build_will_embody_it": "findings."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-07T23:02:20Z",
    "why_it_governs": "Holistic: the trigger change and the events rule touch every chat message and the whole events table, so the restrictive rule acts only on chat events that carry the flag and leaves every other event untouched.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-07T23:02:20Z",
    "why_it_governs": "Traced the reader's flow: a thread opens, messages load, marks appear for the author and leaders; a failed verdict shows the thread without marks rather than an error.",
    "how_this_build_will_embody_it": "layers."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-07T23:02:20Z",
    "why_it_governs": "Proactive: looked past the named column to every place the flag was copied, and found events.payload.",
    "how_this_build_will_embody_it": "findings."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-07T23:02:20Z",
    "why_it_governs": "External config: none beyond the migration being applied to production, which is part of this ship.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-07T23:02:20Z",
    "why_it_governs": "Ground-up: the audit started at the database rules the phone copies.",
    "how_this_build_will_embody_it": "trigger."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-07T23:02:20Z",
    "why_it_governs": "chat_ai_marks is the single verdict; both apps branch on it instead of re-deriving who may see the mark, and the function restates the table's read rules with a harness drift guard.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-12-07T23:02:20Z",
    "why_it_governs": "Append-only respected: the 8 old events are not edited; a read rule hides their flag from those it isn't for.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-07T23:02:20Z",
    "why_it_governs": "Erasure unaffected, verdict: no personal-data deletion path is touched; events stay append-only.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-07T23:02:20Z",
    "why_it_governs": "Understanding gate unaffected, verdict: no problem rows or signal thresholds change; no signal source read the flag.",
    "how_this_build_will_embody_it": "record."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-07T23:02:20Z",
    "why_it_governs": "Guide-don't-overtake strengthened, verdict: a rep can use the coach to author their own message without peers seeing they did.",
    "how_this_build_will_embody_it": "why."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-07T23:02:20Z",
    "why_it_governs": "Control window unaffected, verdict: the mark records help already given; nothing about when guidance runs changes.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-07T23:02:20Z",
    "why_it_governs": "Measurement unaffected, verdict: communication-quality metrics never used the mark as adoption; nothing grades agreement here.",
    "how_this_build_will_embody_it": "record."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-12-07T23:02:20Z",
    "why_it_governs": "Checklist run; phase B (the revoke) is the founder's timing because it depends on the phone store build, and is recorded as such.",
    "how_this_build_will_embody_it": "residual."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-07T23:02:20Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-07T23:02:20Z",
    "why_it_governs": "Citations require a session read; this read caught the wrong A39 citation.",
    "how_this_build_will_embody_it": "Every § and A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-07T23:02:20Z",
    "why_it_governs": "Each mutant on the function, trigger and rule failed the harness; the one survivor is shown equivalent from the table's key, not waved away.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-07T23:02:20Z",
    "why_it_governs": "Reachable: the harness runs in the website check and CI against real Postgres; the phone test runs in the app suite.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-07T23:02:20Z",
    "why_it_governs": "'Verified' means the named commands with exit codes.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A35",
    "source_file": "ThinkerThinker.md",
    "line_range": "900-919",
    "read_at": "2026-12-07T23:02:20Z",
    "why_it_governs": "Named the reliance: the restated read rules hold only while chat_messages keeps exactly its two read rules, and the harness drift guard fails if that changes.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A39",
    "source_file": "ThinkerThinker.md",
    "line_range": "1026-1041",
    "read_at": "2026-12-07T23:02:20Z",
    "why_it_governs": "Not an AI generation surface, verdict: it controls who sees that AI helped, without calling any model.",
    "how_this_build_will_embody_it": "scope."
  }
]
```
