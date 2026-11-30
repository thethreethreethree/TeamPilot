# BUILD - A rep makes one call private

### Private mark (0418)
write-path: POST /api/coach/remote/:id/private { private } inserts call_private_marks through the caller's client; 0418's policy: the call's own rep, phone/video, as themselves; audited call.private / call.unprivate.
read-path: rss_call_hidden_for (phrase hide OR latest private mark; rep and same-company admins exempt) — used by every rss_not_hidden policy and by hiddenFrom/hiddenInCompanyFrom; GET /api/coach/remote/:id/private for the toggle.
