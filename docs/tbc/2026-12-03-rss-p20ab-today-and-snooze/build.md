# BUILD - Phase 20a/20b: flow steps on Today; snooze a step (0425; F26.3)

### Engage
write-path: POST engage/enrolments {kind:'snooze', days:1|3|7} → engage_activities row with snooze_until.
read-path: replayEnrolment → dueAt / snoozedUntil; GET /api/coach/remote/day → today.steps.
