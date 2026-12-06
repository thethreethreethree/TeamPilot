# BUILD - A reply logged on the deal shows on its flow steps

### Reply on flow steps
write-path: none.
read-path: listEngage -> remote_prospects_current.last_reply_at -> compare with enrolment start and its activities -> TodayItem.replyLoggedAt -> StepCard notice.
