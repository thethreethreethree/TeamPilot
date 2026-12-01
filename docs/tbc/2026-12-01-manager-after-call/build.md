# BUILD - A manager's view of a just-finished call: ended at Stop, no trap, refreshes, neutral Coaching, no double score

### Call lifecycle
write-path: coaching_sessions.status ended by finalize for phone/video (setSessionStatus + its lifecycle event); the naming PATCH skips an unchanged status.
read-path: Recordings, objections and the call page see the call as ended; the backlog skips calls ended < 10 min.
