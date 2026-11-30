# BUILD - account brief and timeline filters

### Brief
write-path: POST /api/coach/remote/accounts/[aid]/brief — the caller's client opens the account and its calls; writeAccountBrief stores once per basis with session_ids (service role).
read-path: GET returns the latest brief, stale when the calls changed, none when a call it read is hidden from the reader.

### Timeline
write-path: none.
read-path: the account page filters its timeline by kind and by deal.
