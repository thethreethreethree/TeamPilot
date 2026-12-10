# BUILD - Accounts, the pattern board, team usage and assignments read long id lists in chunks

### Accounts
read-path: listAccounts / accountDetail -> fetchAllPagedIn (contacts, calls, tasks); asserted in accountDetail.activities.test.ts (450 calls: no request over 100, the newest 300 on the timeline; fails on the old code).
write-path: none, read only.
### Pattern board
read-path: readPatterns -> fetchAllPagedIn over pattern ids, sorted by created_at then id; asserted in readPatterns.test.ts (450 patterns: no request over 100; fails on the old code).
write-path: none, read only.
### Team usage
read-path: GET usage -> fetchAllPagedIn over chat ids; asserted in usage route.test.ts (450 chats; fails on the old code).
write-path: none, read only.
### Assignments
read-path: GET assignments -> four fetchAllPagedIn reads, attempts re-sorted by time; asserted in assignments route.test.ts (failed attempts read 500; 450 assignments no request over 100; both fail on the old code).
write-path: none, read only.
