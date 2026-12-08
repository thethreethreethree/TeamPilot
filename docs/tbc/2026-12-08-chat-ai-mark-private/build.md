# BUILD - The coach's-help mark on chat messages reaches only its author and leaders, in messages and in events

### Chat AI mark\nread-path: chats.ts fetchMessages and phone listMessages -> rpc chat_ai_marks -> chat_messages + chat_participants + profiles.\nwrite-path: chat_messages insert -> chat_messages_emit_events (no flag) -> events.
