# BUILD - A meeting review waits for the whole recording, a prep serves one meeting, and the schedule assistant never half-applies

### meeting-review-prep-schedule-apply
read-path: coaching_sessions.status, ended_at, meeting_preps.status, session_id, schedule_employee.status
write-path: meeting_preps update guarded