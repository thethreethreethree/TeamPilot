# BUILD - Ask anyone above you - a rep picks who in their reporting line gets the feedback request

### Ask anyone above you
write-path: FeedbackRequest POST {recipientId} -> route validates against managersAbove -> feedback_requests.recipient_id -> manager_notifications for that person.
read-path: GET -> askable chain for the rep; coaching-inbox lists it as toYou for the recipient.
