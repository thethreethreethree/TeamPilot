# BUILD - The manager's Coach Assessment board counts every door and pitch, on the viewer's day

### Board reads
read-path: board -> /coach-assessment/dashboard?period&today -> doorsFrom = periodStartLocal(...) -> rep_kpi_daily paged; readPitchPeriod -> 100-id chunks -> fetchAllPaged ordered by id; asserted in readTeamAssessment.test.ts, readPitchPeriod.test.ts, CoachAssessmentBoard.render.test.tsx.
write-path: none.
