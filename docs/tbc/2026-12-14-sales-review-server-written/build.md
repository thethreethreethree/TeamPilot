# BUILD - The stored sales review is written by the server after the caller opens the call

### sales-review-server-written
read-path: coaching_sessions via caller RLS
write-path: events coach.sales_review_generated via the service role