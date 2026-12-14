# BUILD - A durability notice is raised once when two sweeps overlap, and a sweep with a failed notice answers 500

### durability-notice-once
read-path: support_durability_checks, support_conversations, events
write-path: events durability_due, support_durability_checks due_notified_at