# BUILD - share links review fixes

### Listing links
write-path: none.
read-path: rss_share_link_list (0400): every link of the call with its open count and last open, working links first; paged.

### Opening a link
write-path: one call_share_views row per open (unchanged).
read-path: POST /api/share { token } — the token from the page's "#", never in a path; no-store and noindex headers; audio signed ten minutes.

### Making a link
write-path: refused for a live call; expiry a minute short of the full days; the URL is siteUrl()/share#token.
read-path: none.
