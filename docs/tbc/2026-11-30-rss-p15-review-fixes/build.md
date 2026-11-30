# BUILD - Phase 15 review fixes; private calls stay visible to managers

### 0419
write-path: none new.
read-path: rss_call_hidden_for — a private call is not hidden from a Sales Coach manager the tree lets see the rep (or any manager when the company has no tree); call_private_marks readable by them.

### Fixes
write-path: share notices upsert (refresh, unread); DELETE of one's own share needs only the grant; auto-close records NO_AUDIO for an abandoned remote call with no recording after a stitch that ran.
read-path: skipped-calls reads score existence with the service role for the calls the manager's read returned (company-pinned); the hidden route always asks the verdict and says when a call is private.
