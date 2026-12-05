# BUILD - Phase 23: time per topic — minutes from the read every call already gets (F10.11)

### Topic time
write-path: call finishes -> generateSessionArtifacts -> runAndStoreIntel -> read with numbered lines -> parseTopicSpans + topicTime -> event coach.session_intel_generated (intel-v2, intel.topicTime).
read-path: GET /api/coach/remote/coverage -> coverageShare (latest read per call; timed, avgMs, timedCalls) -> TeamCoverage minutes.
