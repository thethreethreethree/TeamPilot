# BUILD - The recording purge re-checks a call just before deleting its audio, and the purge, care retention and finance delivery runs fail when work did not land

### purge-rechecks-before-delete
read-path: coaching_sessions, library_items, care_rcd_conversations, fin_report_schedules_due
write-path: coaching_sessions audio pointer, care_rcd_conversations delete