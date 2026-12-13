# BUILD - The agent sees the whole customer thread past 1000 messages; a failed analytics read is a 500, not zeros

### care-thread-and-analytics-reads
read-path: support_messages paged; support_conversations analytics window
write-path: none