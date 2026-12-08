# CHECK - The coach's-help mark on chat messages reaches only its author and leaders, in messages and in events

## Commands

```
sql-harness claim 8 (who sees the mark in messages and events, old events, new events carry no flag, MFA, and a drift guard that chat_messages' read rules are exactly the two restated) passes. Mutations after an unmodified baseline: function without MFA, without the author term, with removed admins counted, trigger keeping the flag, events rule made permissive: each killed. Survivor: dropping left_at from the topic-admin term, equivalent because chat_participants' key is (topic_id, user_id) and the outer check already requires a live row. Website vitest chats.* 21/21; phone chat-ai-marks 3/3 with fail-open, one-shape and never-marked mutants killed.
npm run check → gates the commit
```

## Findings

The events copy was a wider leak than the column (company-readable); found while building and closed in the same migration.

No findings left open at build time.
