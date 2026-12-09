# BUILD - The sessions list shows a call the moment its recording finishes sending

### Sent listener
write-path: runAutoSend -> sent > 0 -> notifySent(sent)
read-path: sessions.tsx onRecordingsSent -> countWaiting + load; asserted in tests/auto-send.test.ts and tests/call-screen-sweep.test.ts.
