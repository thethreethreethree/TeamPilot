# BUILD - Activities in the public read API; deals carry last reply and last meeting

### Activities read API
write-path: none new.
read-path: GET /api/v1/activities -> authenticateApiKey('read') -> deal_activities (company, id desc, page) -> JSON; GET /api/v1/deals -> remote_prospects_current (+ last_reply_at, last_meeting_at).
