# BUILD - Objection tracker

### Reads (0421)
write-path: readCallObjections (service role) after each transcript: objections first, then the read row ('read' with a count, or 'unusable'); nothing on no answer; once per transcript version.
read-path: GET /api/coach/remote/objections through the caller's client (the call's own RLS on both tables; hidden calls hidden) — per type calls, raised, handled, rate, latest misses with ?t=; per rep for a team view. POST read_recent (managers): up to 25 unread calls of the last 30 days, after the reply.
