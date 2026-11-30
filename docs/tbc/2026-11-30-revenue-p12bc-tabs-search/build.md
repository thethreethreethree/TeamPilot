# BUILD - account tabs and global search

### Tabs
write-path: POST /api/coach/remote/account-views through the caller's client (0410: your own; no search text).
read-path: GET account_list_views_current (your own); applyAccountFilters on the list.

### Search
write-path: none.
read-path: /api/search reads accounts_current, remote_prospects_current and contacts_current by name through the caller's client; revenueFailed when any fails.
