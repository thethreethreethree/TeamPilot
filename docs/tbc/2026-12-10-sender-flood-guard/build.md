# BUILD - The email flood guard counts a sender with hundreds of threads instead of reading 0

### Sender flood count
read-path: care inbound email -> countSenderAiReplies -> support_conversations paged -> support_messages count head per 100 conversations; asserted in senderAiReplies.test.ts (450 threads with replies in the last: found, no request over 100; stops at the cap after one request; a failed count is null, not 0; the conversations read carries company_id and customer_id). invariant-audit: 0 violations with the exception removed.
write-path: support_conversation_events ai_suppressed_flood, the existing write, unchanged.
