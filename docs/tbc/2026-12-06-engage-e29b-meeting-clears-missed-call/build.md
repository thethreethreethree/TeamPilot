# BUILD - A meeting held (logged by another tool) clears 'Booked call date passed, no call since'

### Meeting clears a missed booked call
write-path: none new (deal_activities via POST /api/v1/activities).
read-path: remote_prospects_current.last_meeting_at -> toRow lastMeetingAt -> dealRisk missed_next_call -> board / pipeline / askPipeline / daily / drivers.
