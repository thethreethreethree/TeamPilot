# BUILD - A door recording that won't play says so - no silent player

### Unplayable recording
write-path: door recordings stored by the door app (pitches.audio_path), unchanged.
read-path: report-card/[pitchId] audioUrl -> <audio onError> -> audioFailed -> message; onPlay null for transcript and lanes.
UI: PitchDetail Recording card.
