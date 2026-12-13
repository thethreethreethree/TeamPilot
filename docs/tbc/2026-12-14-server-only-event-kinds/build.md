# BUILD - Every event kind only the server writes is refused from a member session

### server-only-event-kinds
read-path: none new
write-path: events, 14 kinds guarded for authenticated and anon