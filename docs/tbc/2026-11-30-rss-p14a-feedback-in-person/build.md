# BUILD - feedback given in person; fuller coaching metrics

### In-person mark (0415)
write-path: POST /api/coach/remote/:id/feedback-mark { withdraw? } inserts into call_feedback_marks through the caller's client; 0415's insert policy requires a Sales Coach manager the tree allows over the call's rep, as themselves, never their own call.
read-path: GET /api/coach/remote/:id/feedback-mark (caller's client, RLS: rep, marker, managers over the rep; hidden calls hidden); loadCoachingEvents reads the marks with the service role pinned to the company, for the calls it was given.

### Coaching metrics
write-path: none.
read-path: GET /api/coach/remote/coaching-metrics?type=all|phone|video narrows the calls read; callsScoreChanged and callsInPerson per manager, this period and the one before; the CSV carries both and the call type.

### Paged coaching reads
write-path: none (reads only).
read-path: recording_comments, recording_comment_revisions (150 ids per chunk), pitch_score_overrides and dispute answers in events now page by id.
