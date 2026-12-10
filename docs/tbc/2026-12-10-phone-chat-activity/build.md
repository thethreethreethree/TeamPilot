# BUILD - The phone's chat list counts every message, and a failed read no longer says 'nothing said yet'

### Phone chat activity
read-path: listTopics -> readTopicActivity (chat_messages by id, 1000 a page) -> counts, lastMessageAt -> topicLine; asserted in mobile tests/topic-line.test.ts (joined with messages null shows the roster only; the read is ordered by id, paged, null on error; both fail on the old code).
write-path: none, read only.
