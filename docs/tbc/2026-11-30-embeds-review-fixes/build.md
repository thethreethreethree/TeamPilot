# BUILD - embeds review fixes

### Player
write-path: an open is counted once per page load; a refresh (re-signing) isn't.
read-path: POST /api/share { token, expect, refresh } — a player returns { audioUrl, player } only; a page expecting the other kind is refused before any read; a failed signing is 503.

### Panel
write-path: none.
read-path: GET share-links returns origin (siteUrl) for both embed codes.
