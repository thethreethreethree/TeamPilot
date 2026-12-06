# BUILD - Replies count against 'gone quiet': a customer's email, message or meeting resets the quiet clock like a call

### Replies count against quiet
write-path: none new (deal_activities via POST /api/v1/activities, E28).
read-path: remote_prospects_current.last_reply_at -> listProspects toRow lastReplyAt -> dealRisk (lastContactAt) -> board / pipeline / askPipeline / daily quietFires (quietFireKey on lastContactAt) / drivers.
