# BUILD - Door session stats — time to first question, time to pitch, objections and close attempts on every door pitch

### Timed lines
write-path: Scribe words (diarize=true, speaker per word) -> transcribeSpeechTimed -> linesFromWords (new line on a new speaker) -> redactLines (same redaction; null if line-by-line could leak) -> writePitchTranscript.lines (0431).
read-path: GET /api/coach/sales-session/report-card/[pitchId] -> lines -> PitchDetail TimedTranscript.
### Door stats
write-path: worker -> analyzePitch v3 (numbered lines with [A]/[B] speaker letters; rep_speaker picked once) -> parseFieldMoments (speaker gate: question/pitch/close on the rep's lines, objections on the other's) -> fieldStats(times) -> writePitchAnalysis.field_stats (0431).
read-path: report-card/[pitchId] -> readFieldStats -> PitchDetail DoorStats; report-card list -> averageFieldStats (30 days) -> PitchPerformance DoorAverages.
