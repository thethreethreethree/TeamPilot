# BUILD - Health redaction - the typed-email rule is linear again (was quadratic)

### Linear email rule
write-path: transcriptTextForStorage -> redactHealthDetails (typed-email rule starts only at the start of a name run).
read-path: stored transcript lines read as before.
