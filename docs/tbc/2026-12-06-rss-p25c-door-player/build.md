# BUILD - Door player - play a door pitch's recording and jump from the transcript

### Door player
write-path: the door app uploads the recording (chunks stitched to <company>/doorlog/<id>/recording.webm, pitchAudioChunks.ts) -> pitches.audio_path (doorlog.ts createPitch); unchanged by this build.
read-path: GET report-card/[pitchId] -> RLS read of pitches (audio_path) -> signAssetUrl(15 min) -> audioUrl (path never returned).
UI: PitchDetail Recording card (<audio controls>), TimedTranscript time buttons -> playAt(startMs).
