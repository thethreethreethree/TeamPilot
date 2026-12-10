# BUILD - Long id lists are split, and the coaching inbox fails loud instead of showing 0 s listened

### Sessions list
read-path: GET /api/coach/sales-session/list -> fetchAllPagedIn(subjects, 100) x3 events reads; asserted in list route.test.ts (250 sessions: no request over 100 subjects, s240 still has its dissect flag; fails with the fix removed).
write-path: none, read only.
### Coaching events
read-path: loadCoachingEvents -> chunks of COACHING_EVENTS_CHUNK=150 -> the existing reads; asserted in feedback.test.ts (500 calls: no request over 150, all 500 calls' marks returned; fails with the split removed).
write-path: none, read only.
### Coaching inbox
read-path: GET /api/coach/remote/coaching-inbox -> fetchAllPagedIn over sessions, reps and listen_events (order id, range) -> items; asserted in coaching-inbox route.test.ts (failed listen read 500; failed call read 500; 250 calls at most 100 ids a request; all three fail on the old route).
write-path: none, read only.
