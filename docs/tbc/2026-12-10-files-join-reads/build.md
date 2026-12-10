# BUILD - The files list fails loud instead of dropping tags; the weekly rep digest reads its whole week

### Files list joins
read-path: listFiles -> fetchJoinRows -> fetchAllPagedIn(file_departments, file_tasks, file_tags); asserted in listFiles.filterBeforeLimit.test.ts (a failed tag read returns null; fails on the old code).
write-path: none, read only.
### Weekly rep digest
read-path: runWeeklyRepDigest -> fetchAllPaged(agent_point_ledger_by_channel by id), fetchAllPaged(coaching_sessions sold by id), fetchAllPagedIn(profiles); asserted in weeklyRepDigest.filters.test.ts (a failed ledger read rejects; fails on the old code; the filter tests still apply in/eq/gte to rows).
write-path: the digest emails, unchanged.
