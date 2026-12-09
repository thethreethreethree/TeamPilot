# BUILD - A stopped pitch cannot be lost before the rep says how the door ended

### Pitch outcome hold
write-path: Stop (or Stop and save on a pitch) -> setPendingPitch -> outcome screen -> savePitch -> persistRecording -> sendNow
read-path: leaving with pendingPitch set -> usePreventRemove -> alert, no dispatch; asserted in tests/pitch-outcome-cannot-be-left.test.ts.
