# BUILD - Lost door recording alerts — a recording the phone lost tells the rep and their managers the same day

### Lost recording alert
write-path: phone zero-audio capture -> POST /api/coach/sales-session/door-log/capture-diag -> event doorlog.capture_failed -> notifyDoorRecordingLost -> manager_notifications (door_recording_lost, once per rep per day).
read-path: GET /api/coach/gamification/notifications -> NotificationBell text + link (rep: door app; manager: doors).
