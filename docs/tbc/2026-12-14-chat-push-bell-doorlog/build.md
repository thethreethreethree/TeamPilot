# BUILD - Chat pushes carry only real text to current members, the bell finds older notifications, and door targets count every worked day

### chat-push-bell-doorlog
read-path: chat_messages, profiles, chat_topics, chat_participants, events paged, door_knocks_live paged, problems, resolutions
write-path: chat_topics updates with returned ids, rep_pattern_summaries upsert checked