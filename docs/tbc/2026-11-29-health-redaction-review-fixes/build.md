# BUILD - health redaction review fixes

### Stores
write-path: the door-log worker stores (and analyses) the transcript through transcriptTextForStorage with the company's setting; the re-transcribe route redacts segments before caching or returning them.
read-path: none.

### Rules
write-path: none.
read-path: redactHealthDetails(text, { speaker }) — profession rule only on non-rep lines; narrower suite/unit, email, street, ID and age rules.
