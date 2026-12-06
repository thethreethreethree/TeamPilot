# BUILD - Accounts count a logged reply as contact

### Accounts replies
write-path: none.
read-path: remote_prospects_current (+last_reply_at) -> listAccounts lastReplyAt -> sort by lastContactAt -> applyAccountFilters(quietDays via lastContactAt) -> table.
