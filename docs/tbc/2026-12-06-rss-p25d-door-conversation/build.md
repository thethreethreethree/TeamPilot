# BUILD - Door conversation - talk-time lanes, talk share by time, longest monologue, longest customer story, patience on door pitches

### Door conversation
write-path: the worker writes pitch_transcripts.lines (speaker per line) and pitch_analyses.field_stats.repSpeaker (Phase 25); unchanged here.
read-path: GET report-card/[pitchId] -> doorConversation(lines, repSpeaker) -> conversation (null without a named rep).
UI: PitchDetail Conversation card; lane stretches -> playAt(startMs).
