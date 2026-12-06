# BUILD - The phone's call screen shows the manager's comments on the call

### Phone call comments\nread-path: phone -> pitch_scores (id by session_id, RLS) -> GET /api/coach/sales-session/pitch-recordings?pitchId= (Bearer) -> parseComments/mergeComments -> card.\nwrite-path: none.
