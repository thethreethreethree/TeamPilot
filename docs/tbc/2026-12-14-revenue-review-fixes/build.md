# BUILD - Send to CRM retries on a failed read; co-owned deals past 150 count; account timelines keep the newest calls

### revenue-review-fixes
read-path: CRM payload reads, remote_prospects_current by id chunks, account link reads
write-path: webhook_attempts failed attempt on read failure