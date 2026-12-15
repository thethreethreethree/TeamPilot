# BUILD - A date that does not exist, such as February 31, is refused with a plain reason on every route that takes a day

### real-calendar-days
read-path: day query parameters go through isRealDay
write-path: day fields in route schemas go through IsoDaySchema