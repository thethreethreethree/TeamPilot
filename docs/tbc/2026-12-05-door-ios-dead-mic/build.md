# BUILD - Door app on iPhone: Record re-opens a mic that iOS ended between doors

### Door recording
write-path: Record -> arm() (re-acquire if track not live) -> MediaRecorder on a live track -> chunk upload / pitch save (unchanged).
read-path: stop() -> capture diag reads the live track's state (trackReadyState).
