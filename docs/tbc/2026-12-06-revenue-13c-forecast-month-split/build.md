# BUILD - Forecast month split - Commit and Best case can say how they fall across the quarter's months

### Forecast month split
write-path: ForecastBoard Save -> POST /api/coach/remote/forecast {kind: submit, months} -> splitMatches -> forecast_submissions insert (caller's RLS; 0434 check).
read-path: GET forecast -> forecast_submissions.months -> Submission.months -> SubmissionDetail 'By month'.
