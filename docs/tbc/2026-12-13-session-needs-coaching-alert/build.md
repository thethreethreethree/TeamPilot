# BUILD - A session scored in the lowest band tells the rep managers it needs coaching

### session-needs-coaching-alert
read-path: agent_point_ledger band from bankSessionPoints.
write-path: manager_notifications type session_needs_coaching by the after-pitch flow.
