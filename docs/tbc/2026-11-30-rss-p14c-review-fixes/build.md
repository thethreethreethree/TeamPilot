# BUILD - phase 14c review fixes

### Deal practice recording
write-path: the roleplay review with dealRun records the practice score under "Practice for a deal's next call" (recordPracticeScore), never the deal-derived focus; a test run is unchanged.
read-path: the rep's practice history shows that label.

### Name scrubbing
write-path: none.
read-path: GET dry-run replaces person names and their parts (two letters or more, everyday words kept), and a company's full name and distinctive first word.
