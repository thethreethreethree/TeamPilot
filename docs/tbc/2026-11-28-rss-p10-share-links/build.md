# BUILD - customer share links

### Making a link
write-path: POST /api/coach/remote/[id]/share-links (the call's rep or an admin; switch on; phone/video sales call; not hidden) inserts call_share_links with the token's sha256 only; revoke sets revoked_at; both audited.
read-path: GET lists the call's links with views and last open.

### Opening a link
write-path: GET /api/share/[token] appends a call_share_views row per open.
read-path: the link by hash (not revoked, not expired), the call's lines minus active trims, the clip's lines by time; the recording signed for an hour only for a whole, untrimmed call.
