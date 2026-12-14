# BUILD - Account figures count every deal, a deal with many calls still opens, and deal writes stop calling failures not found

### revenue-reads-complete
read-path: remote_prospects_current, remote_prospect_calls, coaching_sessions, tasks, accounts, account_briefs, engage_enrolments
write-path: remote_prospect_calls insert and tasks insert error mapping