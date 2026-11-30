# BUILD - Calls not processed, and why

### Report
write-path: none (session_failures is written by the pipeline, unchanged).
read-path: GET /api/coach/remote/skipped-calls?days&team reads session_failures, the calls and their scores through the caller's client (0275's policy is the call's own; hidden calls stay hidden); skippedCalls keeps the latest reason per call and drops calls remoteStage calls scored or live; SkippedCalls on Coaching.
