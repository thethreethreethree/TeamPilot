# BUILD - Manager copy lookup fails soft and reads every manager

### Manager copy hardening
write-path: none.
read-path: listEngage -> managerEmails(chunks of 200: profiles pinned to company -> getUserById) -> Map | 'failed' -> TodayItem.copy.failed.
