# BUILD - Share a call with a colleague

### Share
write-path: POST /api/coach/remote/:id/share-colleague inserts call_access_grants (service role, pinned to the caller's company) after the caller opens the call through their own client; refuses self, the rep, a removed person, a call hidden from the colleague, a duplicate; bell rows for the colleague and the rep; audited call.grant (kind colleague). DELETE revokes the caller's own share (call_access_revocations).
read-path: GET lists the caller's own active shares; the shared-call route (unchanged gate: an active grant, not hidden) returns sharedBy and the whole transcript (paged).
