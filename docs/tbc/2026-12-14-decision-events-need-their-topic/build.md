# BUILD - Decision Dialogue events can only be filed by an active participant of their topic

### decision-events-need-their-topic
read-path: chat_participants via is_topic_participant
write-path: events decision kinds guarded