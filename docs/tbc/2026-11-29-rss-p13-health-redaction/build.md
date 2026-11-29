# BUILD - health-detail redaction

### Setting
write-path: POST /api/coach/remote/settings/redaction (company admin) appends company_redaction_settings; audited redaction.health_set; the cache forgotten.
read-path: GET for anyone in the company; HealthRedactionPanel on Protection.

### Storage
write-path: appendTranscriptSegment, replaceSessionTranscript, the line-correction route and call notes store transcriptTextForStorage(text, { health }) — health from healthRedactionForStorage (cached a minute; unreadable or no company → redacted).
read-path: none.
