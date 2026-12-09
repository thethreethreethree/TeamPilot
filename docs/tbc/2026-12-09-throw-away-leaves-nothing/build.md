# BUILD - A thrown-away recording stays thrown away; the record screen says when the microphone is still starting

### Throw it away
write-path: leave guard 'Throw it away' -> discardRef.current() -> clearRecordingStarted() -> recorder.stop() -> File(uri).delete() -> navigation.dispatch(action)
read-path: next launch reads recording.inflight.v1 -> absent -> nothing resurrected; asserted in tests/throw-away-leaves-nothing.test.ts and observed on the simulator (marker cleared, no file, queue 0).
