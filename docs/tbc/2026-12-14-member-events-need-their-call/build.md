# BUILD - A member may write events only about calls they can open; consent and mention kinds are server-only

### member-events-need-their-call
read-path: coaching_sessions and pitch_scores under the caller RLS inside the guard
write-path: events insert guard trigger