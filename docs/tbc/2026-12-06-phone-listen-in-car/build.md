# BUILD - The phone keeps playing a call when locked, with lock-screen and CarPlay Now Playing controls

### Phone listen in the car\nread-path: call screen -> signed recording URL (existing) -> RecordingPlayer with nowPlaying.\nwrite-path: none; device audio session only (LISTEN_AUDIO_MODE on first play, RELEASED_AUDIO_MODE on unmount).
