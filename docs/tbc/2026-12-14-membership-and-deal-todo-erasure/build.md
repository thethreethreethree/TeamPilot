# BUILD - Membership is admin managed, joining another company starts clean, and erasure by name reaches deal to-dos

### membership-admin-managed
read-path: accept_invitation reads the caller profile and the old company admins; rss_erasure_brief_matches reads remote_prospect_tasks and tasks
write-path: guard_profile_privileged_columns refuses status changes; accept_invitation upserts profiles; rss_erase_brief_mentions blanks tasks