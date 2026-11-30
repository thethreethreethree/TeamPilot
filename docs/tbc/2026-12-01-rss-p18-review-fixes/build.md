# BUILD - Phase 18 review fixes: objections stored once, Read recent calls walks on, the Board's All lists every deal

### Objections
write-path: call_objections rows once per (call, version, type, line) — 0422; a read row with 0 objections for calls where the customer never spoke.
read-path: the tracker counts each objection once; examples' times in one query.
### Board
write-path: none.
read-path: All lists every deal the total counts.
