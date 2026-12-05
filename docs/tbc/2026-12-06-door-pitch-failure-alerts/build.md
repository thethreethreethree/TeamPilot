# BUILD - Door pitch failure alerts — a failed pitch tells the rep and their managers the same day

### Failure alert
write-path: door worker failure -> setPitchStatus(status failed) -> notifyDoorPitchFailed -> manager_notifications (door_pitch_failed, once per pitch per person).
read-path: GET /api/coach/gamification/notifications -> NotificationBell text + link to /dashboard/sales-coach/doors/report-card/[pitch].
