# BUILD - One tap on Record this pitch starts the recording; leaving mid-recording is held on the native stack

### One-tap pitch recording
write-path: Record this pitch -> router.push(record, {pitch:'1', start:'1'}) -> effect (once: ref + setParams) -> setTimeout -> start() -> recorder.record(); asserted in tests/one-tap-pitch-record.test.ts.
read-path: Back while recording -> usePreventRemove(state.isRecording) -> Alert (Stop and save / Keep recording / Throw it away) -> navigation.dispatch(data.action); asserted in the same test file.
