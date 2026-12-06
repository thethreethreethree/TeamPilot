# BUILD - Coaching API - per-manager coaching counts over 7/30/90 days, by the inbox's own rule

### Coaching API
write-path: none — read-only.
read-path: key -> authenticateApiKey(read) -> coaching_sessions (company, phone/video, 180+days) minus hidden -> loadCoachingEvents -> feedbackTotals(period) -> managers[].
