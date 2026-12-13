# BUILD - Online Sales Competition in Action mode: team vs team or 1-on-1, a prize, live results from scored calls

### online-sales-competition
read-path: remote_competitions and remote_competition_cancels pinned to company_id; pitch_scores through readPitchPeriod; profiles pinned to company_id.
write-path: remote_competitions and remote_competition_cancels inserts by the routes after the manager check, with audit rows.
