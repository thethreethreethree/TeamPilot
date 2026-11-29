# BUILD - call embeds

### Player
write-path: POST share-links { kind: "player" } (whole call, playable only) inserts call_share_links kind player; returns /embed#token and an iframe code.
read-path: POST /api/share returns the recording only for a player (readSharedCall); /embed plays it.

### Internal embed
write-path: none.
read-path: GET /api/embed/call/[id] — signed in, the call opened through the viewer's client, then readSharedCall; /embed/call/[id] shows it or "Open this call in EloState".
