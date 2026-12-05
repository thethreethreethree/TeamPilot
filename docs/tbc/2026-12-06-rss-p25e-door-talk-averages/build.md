# BUILD - Door talk averages - talk share, monologue, customer story and patience over the last 30 days on Pitch Performance

### Door talk averages
write-path: worker -> fieldStats(moments, timedLines) -> doorConversation -> field_stats.talk (0431 column, v1 shape).
read-path: GET report-card -> readFieldStats -> averageFieldStats -> doorStats.talk {repShare, longestMonologueMs, longestStoryMs, patienceMs, talkFrom}.
UI: PitchPerformance DoorAverages talk rows.
